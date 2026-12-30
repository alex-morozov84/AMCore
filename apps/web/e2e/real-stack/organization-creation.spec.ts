import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { DEFAULT_LOCALE, SERVED_LOCALES } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { expectNoAxeViolations } from '../shared/axe'
import { messages } from '../shared/product-settings'
import { activeTarget, guardedSql } from '../support/managed-target.mjs'
import { prepareAdminOrganization } from '../support/organization-account'
import { closedCreationHasMembership, selfServiceCreation } from '../support/product-expectations'

import {
  ensureAdministrationSession,
  productAdministrationOrigin,
  signInPreparedBrowserAccount,
  uniqueEmail,
} from './helpers'
import { organizationUi } from './organization-context.helpers'

if (!selfServiceCreation) {
  test(
    'closed creation refuses an admitted account without writing an organization',
    { annotation: { type: 'case-id', description: 'closed-organization-creation' } },
    async ({ page, context }) => {
      const email = uniqueEmail('denied-creation')
      const signedIn = await signInPreparedBrowserAccount(context.request, email)
      expect(signedIn.status()).toBe(200)
      const { user } = await signedIn.json()
      expect(user.email === email).toBe(true)
      const userId: string = user.id
      expect(userId).toBeTruthy()
      const org = closedCreationHasMembership
        ? prepareAdminOrganization(userId, 'Existing organization')
        : undefined
      await ensureAdministrationSession(context, email, org && { userId, organizationId: org.id })
      const origin = productAdministrationOrigin()
      const ui = organizationUi(DEFAULT_LOCALE)
      await page.goto(ui.url())
      const create = page.getByRole('button', {
        name: messages.organizationCreation.create,
        exact: true,
      })
      if (org) {
        await expect(page).toHaveURL(ui.url('/' + org.id))
        await expect(page.getByRole('status').filter({ hasText: ui.text('loaded') })).toBeAttached()
        await expect(page.getByRole('heading', { name: org.name, exact: true })).toBeVisible()
        await expect(create).toHaveCount(0)
        await page.goto(ui.url() + '?view=list')
        const link = page.getByRole('link', { name: ui.open(org.name), exact: true })
        await expect(link).toBeVisible()
        await expect(link).toHaveAttribute('href', ui.path('/' + org.id))
      } else {
        await expect(page.getByRole('heading', { name: ui.text('emptyTitle') })).toBeVisible()
      }
      await expect(
        page.getByText(messages.organizationCreation.disabled, { exact: true })
      ).toBeVisible()
      await expect(create).toHaveCount(0)
      const bootstrap = await context.request.get(
        new URL('/api/product-access/bootstrap', origin).href
      )
      expect(bootstrap.status()).toBe(200)
      const { binding, actor } = await bootstrap.json()
      expect(actor.id === userId && actor.email === email).toBe(true)
      expect(binding).toBeTruthy()
      const operationId = crypto.randomUUID()
      const slug = 'closed-' + operationId
      const state = () =>
        guardedSql(
          `SELECT (SELECT count(*) FROM core.organizations WHERE slug=:'slug'),
       (SELECT count(*) FROM core.organization_creation_results WHERE "operationId"=:'id'),
       count(*), min("organizationId"), min(id) FROM core.org_members WHERE "userId"=:'user';`,
          { slug, id: operationId, user: userId }
        ).trim()
      const before = state()
      if (org) {
        const [organizations, results, memberships, organizationId, memberId] = before.split('|')
        expect([organizations, results, memberships]).toEqual(['0', '0', '1'])
        expect(organizationId).toBe(org.id)
        expect(memberId).toBeTruthy()
      } else expect(before).toBe('0|0|0||')
      const result = await context.request.post(
        new URL('/api/product-access/organizations', origin).href,
        {
          headers: { origin, 'X-AMCore-Context-Session': binding },
          data: { name: 'Closed creation', slug, operationId },
        }
      )
      expect(result.status()).toBe(403)
      expect((await result.json()).errorCode).toBe('ORGANIZATION_CREATION_DISABLED')
      expect(state()).toBe(before)
    }
  )
}

for (const locale of selfServiceCreation ? SERVED_LOCALES : []) {
  test(`creation ${locale}: occupied identifier is explained and cancel clears its error`, async ({
    page,
    context,
  }) => {
    const target = activeTarget()
    const ui = organizationUi(locale)
    const text = JSON.parse(
      readFileSync(join(target.snapshot, `apps/web/messages/${locale}.json`), 'utf8')
    ).organizationCreation
    const email = uniqueEmail(`slug-conflict-${locale}`)
    const signedIn = await signInPreparedBrowserAccount(context.request, email)
    expect(signedIn.status()).toBe(200)
    const slug = `review-${locale}-${crypto.randomUUID()}`
    const bootstrap = await context.request.get('/api/product-access/bootstrap')
    expect(bootstrap.status()).toBe(200)
    const { binding } = await bootstrap.json()
    const initial = await context.request.post('/api/product-access/organizations', {
      headers: { origin: target.origins.product, 'X-AMCore-Context-Session': binding },
      data: { name: 'Original company', slug, operationId: crypto.randomUUID() },
    })
    expect(initial.status()).toBe(201)
    await ensureAdministrationSession(context, email)
    await page.goto(`${ui.url()}?view=list`)
    await page.getByRole('button', { name: text.create, exact: true }).click()
    await expect(page.getByLabel(text.name, { exact: true })).toBeFocused()
    await expect(page.getByLabel(text.slug, { exact: true })).toHaveValue('')
    await page.getByLabel(text.name, { exact: true }).fill('Second company')
    await page.getByLabel(text.slug, { exact: true }).fill(slug)
    await expect(page.getByLabel(text.name, { exact: true })).toHaveValue('Second company')
    await expect(page.getByLabel(text.slug, { exact: true })).toHaveValue(slug)
    const conflict = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/product-access/organizations') &&
        response.request().method() === 'POST'
    )
    await page.getByRole('button', { name: text.create, exact: true }).click()
    expect((await conflict).status()).toBe(409)
    await expect(page.getByText(text.slugTaken, { exact: true })).toBeVisible()
    await expect(page.getByLabel(text.name, { exact: true })).toHaveValue('Second company')
    await expect(page.getByLabel(text.slug, { exact: true })).toHaveValue(slug)
    await expectNoAxeViolations(page)
    await page.getByRole('button', { name: text.cancel, exact: true }).click()
    await expect(page.getByText(text.slugTaken, { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: text.create, exact: true })).toBeFocused()
    await page.getByRole('button', { name: text.create, exact: true }).click()
    await expect(page.getByText(text.slugTaken, { exact: true })).toHaveCount(0)
    await expect(page.getByLabel(text.name, { exact: true })).toHaveValue('')
    await expect(page.getByLabel(text.name, { exact: true })).toBeFocused()
    await expect(page.getByLabel(text.slug, { exact: true })).toHaveValue('')
    await page.getByLabel(text.name, { exact: true }).fill('Second company')
    const nextSlug = `${slug}-2`
    await page.getByLabel(text.slug, { exact: true }).fill(nextSlug)
    await expect(page.getByLabel(text.name, { exact: true })).toHaveValue('Second company')
    await expect(page.getByLabel(text.slug, { exact: true })).toHaveValue(nextSlug)
    const created = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' && r.url().endsWith('/api/product-access/organizations')
    )
    await page.getByRole('button', { name: text.create, exact: true }).click()
    expect((await created).status()).toBe(201)
    await expect(
      page.getByRole('heading', { name: 'Second company', exact: true, level: 1 })
    ).toBeVisible()
  })

  test(`creation ${locale}: lost commit reply, reload and exact repeat create one organization`, async ({
    page,
    context,
  }) => {
    const target = activeTarget()
    const ui = organizationUi(locale)
    const text = JSON.parse(
      readFileSync(join(target.snapshot, `apps/web/messages/${locale}.json`), 'utf8')
    ).organizationCreation
    const email = uniqueEmail(`create-${locale}`)
    const signedIn = await signInPreparedBrowserAccount(context.request, email)
    expect(signedIn.status()).toBe(200)
    await ensureAdministrationSession(context, email)
    await page.goto(ui.url())
    await page.setViewportSize({ width: 375, height: 900 })
    await page.getByRole('button', { name: text.create, exact: true }).click()
    await expect(page.getByLabel(text.name, { exact: true })).toBeFocused()
    await page.getByLabel(text.name, { exact: true }).fill(`New company ${locale}`)
    await page.getByRole('button', { name: text.cancel, exact: true }).click()
    await expect(page.getByRole('button', { name: text.create, exact: true })).toBeFocused()
    await page.getByRole('button', { name: text.create, exact: true }).click()
    await expect(page.getByLabel(text.name, { exact: true })).toBeFocused()
    await page.getByLabel(text.name, { exact: true }).fill(`New company ${locale}`)
    await expect(page.getByLabel(text.name, { exact: true })).toHaveValue(`New company ${locale}`)
    await expect(page.getByLabel(text.slug, { exact: true })).toHaveValue('')
    const operationIds: string[] = []
    const replyStatuses: number[] = []
    let discardReply = true
    await page.route('**/api/product-access/organizations', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      const input = route.request().postDataJSON()
      expect(input.name).toBe(`New company ${locale}`)
      expect(input).not.toHaveProperty('slug')
      operationIds.push(input.operationId)
      const response = await route.fetch()
      replyStatuses.push(response.status())
      expect(response.status()).toBe(201)
      if (discardReply) {
        discardReply = false
        await route.abort('failed')
      } else await route.fulfill({ response })
    })
    await page.getByRole('button', { name: text.create, exact: true }).click()
    await expect.poll(() => replyStatuses[0]).toBe(201)
    await expect(page.getByText(text.unknown, { exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByText(text.unknown, { exact: true })).toBeVisible()
    // A newly present single membership must not bypass unresolved-operation recovery.
    expect(new URL(page.url()).pathname).toBe(ui.path())
    await expectNoAxeViolations(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('button', { name: text.repeat, exact: true }).click()
    await expect.poll(() => replyStatuses.length).toBe(2)
    await expect(
      page.getByRole('heading', { name: `New company ${locale}`, exact: true, level: 1 })
    ).toBeVisible()
    expect(operationIds).toHaveLength(2)
    expect(operationIds[0]).toBe(operationIds[1])
    expect(
      guardedSql(
        'SELECT count(*) FROM core.organization_creation_results WHERE "operationId"=:\'id\';',
        { id: operationIds[0] }
      ).trim()
    ).toBe('1')
    expect(
      guardedSql(
        'SELECT count(*) FROM core.org_members m JOIN core.users u ON u.id=m."userId" WHERE u."emailCanonical"=:\'email\';',
        { email }
      ).trim()
    ).toBe('1')
    await expectNoAxeViolations(page)
  })
}
