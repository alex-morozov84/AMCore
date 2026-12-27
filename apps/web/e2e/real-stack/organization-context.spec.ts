import { randomUUID } from 'node:crypto'

import { SERVED_LOCALES } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { expectNoAxeViolations } from '../shared/axe'
import { messagesForLocale } from '../shared/product-settings'
import { observeContextReads, saveContextDiagnostics } from '../support/context-read-diagnostics'
import { activeTarget, guardedExec, guardedSql } from '../support/managed-target.mjs'
import { resetBrowserProbeDomainBudget } from '../support/mfa-domain-fixture.mjs'
import { prepareAdminOrganization } from '../support/organization-account'
import { preparePasswordAccount } from '../support/password-account'

import { directApi, proveOwnedRefresh } from './credential-containment.helpers'
import {
  browserCredentialRequest,
  ensureAdministrationSession,
  logoutViaApi,
  productAdministrationOrigin,
  signInPreparedBrowserAccount,
  TEST_PASSWORD,
  uniqueEmail,
} from './helpers'
import { organizationUi } from './organization-context.helpers'

let phase = 'setup'
let diagnostic: ReturnType<typeof observeContextReads>
test.beforeEach(async ({ page }) => {
  phase = 'setup'
  diagnostic = observeContextReads(page, () => phase)
})
test.afterEach(async ({ page }, info) => {
  await saveContextDiagnostics(info, 'session-fence', {
    ...(await diagnostic()),
    pageClosed: page.isClosed(),
  })
})

test('organization foundation: ordered lifecycle, targets, session fence and responsive UI', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.name))
  const email = uniqueEmail('organization-context')
  const ui = organizationUi()
  const origin = activeTarget().origins.product
  expect((await signInPreparedBrowserAccount(context.request, email)).status()).toBe(200)
  const login = await directApi('auth/login', { email, password: TEST_PASSWORD })
  const actor = login.user
  await ensureAdministrationSession(context, email)
  const adminOrigin = productAdministrationOrigin()
  const separate = adminOrigin !== origin
  const first = prepareAdminOrganization(login.user.id, 'Company Alpha')
  const calls: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    // Creation availability is independent of the existing authority-read sequence below.
    if (path.startsWith('/api/product-access/') && !path.endsWith('/creation-policy')) {
      calls.push(path)
    }
  })

  await page.goto(ui.url())
  await expect(page).toHaveURL(new RegExp(`${ui.path(`/${first.id}`)}$`))
  await expect(page.getByRole('heading', { name: 'Company Alpha', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: ui.text('access') })).toBeVisible()
  await expect(page.getByText(ui.text('permitted'), { exact: true })).toBeVisible()
  expect(calls).toEqual([
    '/api/product-access/bootstrap',
    '/api/product-access/organizations',
    '/api/product-access/bootstrap',
    `/api/product-access/organizations/${first.id}/context`,
  ])
  await page.getByRole('link', { name: ui.text('all'), exact: true }).click()
  await expect(page).toHaveURL(/view=list/)
  await expect(page.getByRole('link', { name: ui.open('Company Alpha') })).toBeVisible()
  await expectNoAxeViolations(page)

  const second = prepareAdminOrganization(
    login.user.id,
    'Company Beta with a deliberately long organization name for narrow screens'
  )
  await page.getByRole('button', { name: ui.text('refresh'), exact: true }).click()
  await expect(page.getByRole('link', { name: ui.open(second.name) })).toBeVisible()
  await page.getByRole('link', { name: ui.open('Company Alpha') }).click()
  await expect(page.getByRole('heading', { name: 'Company Alpha', exact: true })).toBeVisible()
  const other = await context.newPage()
  await other.goto(ui.url(`/${second.id}`))
  await expect(other.getByRole('heading', { name: second.name, exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Company Alpha', exact: true })).toBeVisible()
  await other.close()

  // Take the baseline only when the previous step's background reads have finished; otherwise a
  // late context read of that step is counted as part of the resume.
  await expect(page.locator('[aria-busy="false"]')).toBeVisible()
  await expect(page.getByRole('button', { name: ui.text('refresh'), exact: true })).toBeEnabled()
  const beforeResume = calls.length
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  })
  await expect(page.locator('[aria-busy="true"]')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Company Alpha', exact: true })).toBeVisible()
  // The reads start after the events are handled, so wait for them instead of sampling once.
  await expect
    .poll(() => calls.slice(beforeResume))
    .toEqual([
      '/api/product-access/bootstrap',
      `/api/product-access/organizations/${first.id}/context`,
    ])

  const cookieName = separate ? '__Host-amcore_staff_session' : 'amcore_session'
  const cookie = (await context.cookies(adminOrigin)).find((value) => value.name === cookieName)!
  const namespace = separate ? 'web:staff-session:v1' : 'web:session:v1'
  await proveOwnedRefresh(
    cookie.value,
    actor,
    async () => {
      const beforeRefresh = calls.length
      await page.getByRole('button', { name: ui.text('refresh'), exact: true }).click()
      await expect(page.locator('[aria-busy="false"]')).toBeVisible()
      await expect
        .poll(() => calls.slice(beforeRefresh))
        .toEqual([
          '/api/product-access/bootstrap',
          `/api/product-access/organizations/${first.id}/context`,
        ])
    },
    namespace
  )

  // Keep a real administrator when the original actor loses all authority in Alpha.
  const remaining = await preparePasswordAccount(uniqueEmail('remaining-admin'), TEST_PASSWORD)
  const added = guardedSql(
    `WITH member AS (
       INSERT INTO core.org_members (id,"userId","organizationId")
       VALUES (:'member',:'user',:'org') RETURNING id
     ), granted AS (
       INSERT INTO core.member_roles (id,"memberId","roleId")
       SELECT :'grant',member.id,r.id FROM member CROSS JOIN core.roles r
       WHERE r.name='ADMIN' AND r."isSystem" AND r."organizationId" IS NULL RETURNING id
     ) UPDATE core.organizations SET "aclVersion"="aclVersion"+1
       WHERE id=:'org' AND (SELECT count(*) FROM granted)=1 RETURNING "aclVersion";`,
    { user: remaining, org: first.id, member: randomUUID(), grant: randomUUID() }
  )
  const version = Number(added.trim().split('\n')[0])
  expect(version).toBeGreaterThan(0)
  // Current authority changes without replacing this actor's session or selected URL.
  const roleRemoval = guardedSql(
    `DELETE FROM core.member_roles WHERE "memberId" IN (SELECT id FROM core.org_members WHERE "userId"=:'actor' AND "organizationId"=:'org'); UPDATE core.organizations SET "aclVersion"="aclVersion"+1 WHERE id=:'org';`,
    { actor: actor.id, org: first.id }
  )
  await page.getByRole('button', { name: ui.text('refresh'), exact: true }).click()
  expect(roleRemoval).toContain('DELETE 1')
  await expect(page.getByText(ui.text('notPermitted'), { exact: true })).toBeVisible()
  const membershipRemoval = guardedSql(
    `DELETE FROM core.org_members WHERE "userId"=:'actor' AND "organizationId"=:'org'; UPDATE core.organizations SET "aclVersion"="aclVersion"+1 WHERE id=:'org';`,
    { actor: actor.id, org: first.id }
  )
  await page.getByRole('button', { name: ui.text('refresh'), exact: true }).click()
  expect(membershipRemoval).toContain('DELETE 1')
  expect(
    Number(
      guardedSql(`SELECT "aclVersion" FROM core.organizations WHERE id=:'org';`, {
        org: first.id,
      }).trim()
    )
  ).toBe(version + 2)
  const stillAdmitted = await context.request.get(new URL('/api/auth/me', adminOrigin).href)
  expect(stillAdmitted.status()).toBe(200)
  expect((await stillAdmitted.json()).user.id).toBe(actor.id)
  await expect(page.getByText(ui.adminText('unavailableTitle'), { exact: true })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe(ui.path(`/${first.id}`))
  await expect(page.getByText('Company Alpha', { exact: true })).toHaveCount(0)

  for (const locale of SERVED_LOCALES)
    for (const dark of [false, true])
      for (const width of [1440, 375]) {
        // Each presentation variant is independent of source-volume admission.
        resetBrowserProbeDomainBudget()
        await page.setViewportSize({ width, height: 900 })
        await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' })
        await page.goto(organizationUi(locale).url(`/${second.id}`))
        await expect(page.getByRole('heading', { name: second.name, exact: true })).toBeVisible()
        await expect(page.locator('html')).toHaveClass(dark ? /dark/ : /^(?!.*\bdark\b).*$/)
        // The heading is server-rendered; scan only once the client has finished loading, when the
        // refresh button is no longer in its half-transparent "Checking access…" state.
        await expect(
          page.getByRole('button', { name: organizationUi(locale).text('refresh'), exact: true })
        ).toBeEnabled()
        await expectNoAxeViolations(page)
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
        ).toBe(true)
        await page.screenshot({
          path: test.info().outputPath(`context-${locale}-${dark ? 'dark' : 'light'}-${width}.png`),
          fullPage: true,
        })
      }

  resetBrowserProbeDomainBudget()
  const lastLocale = SERVED_LOCALES.at(-1)!
  const lastUi = organizationUi(lastLocale)
  await page
    .getByRole('button', { name: messagesForLocale(lastLocale).nav.toggleSidebar, exact: true })
    .first()
    .click()
  const mobile = page.locator('[data-slot="sidebar"][data-mobile="true"]')
  await expect(mobile).toBeVisible()
  await mobile.getByRole('link', { name: lastUi.text('title'), exact: true }).click()
  await expect(page).toHaveURL(`${lastUi.url()}?view=list`)
  await expect(mobile).toHaveCount(0)
  await page.getByRole('link', { name: lastUi.open(second.name), exact: true }).click()
  await expect(page.getByRole('heading', { name: second.name, exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: lastUi.text('refresh'), exact: true })
  ).toBeEnabled()

  phase = 'credential-attempt'
  const profileUrl = new URL('/api/auth/me', adminOrigin).href
  const oldIdentity = await context.request.get(profileUrl)
  expect(oldIdentity.status()).toBe(200)
  const oldBinding = oldIdentity.headers()['x-amcore-context-session']
  expect(oldBinding).toBeTruthy()
  await logoutViaApi(
    context.request,
    adminOrigin,
    separate ? '/api/product-admin/auth/logout' : '/api/auth/logout'
  )
  // Exercise the real signed-out interval before publishing the replacement.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(
    page.getByText(lastUi.text('missingTitle'), { exact: true }).or(
      page.getByRole('button', {
        name: messagesForLocale(lastLocale).auth.login,
        exact: true,
      })
    )
  ).toBeVisible()
  await expect(page.getByText(second.name, { exact: true })).toHaveCount(0)

  const replacement = await browserCredentialRequest(
    context.request,
    separate ? '/api/product-admin/auth/login' : '/api/auth/login',
    {
      headers: { origin: adminOrigin },
      data: { email, password: TEST_PASSWORD },
    }
  )
  expect(replacement.status()).toBe(200)
  phase = 'new-identity'
  const newIdentity = await context.request.get(profileUrl)
  expect(newIdentity.status()).toBe(200)
  expect((await newIdentity.json()).user.id).toBe(actor.id)
  expect(newIdentity.headers()['x-amcore-context-session']).not.toBe(oldBinding)

  // Keep the stale-binding proof independent of the page's already terminal 401.
  const stale = await context.request.get(
    new URL(`/api/product-access/organizations/${second.id}/context`, adminOrigin).href,
    { headers: { 'x-amcore-context-session': oldBinding! } }
  )
  expect(stale.status()).toBe(409)
  expect((await stale.json()).errorCode).toBe('CONTEXT_SESSION_CHANGED')
  await expect(page.getByText(second.name, { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
  // Vault capability checks above mutate only this cookie; never reset shared counters or limits.
  expect(
    guardedExec('redis', 'redis-cli', 'EXISTS', `${namespace}:${cookie.value}`).trim()
  ).toMatch(/^[01]$/)
})

test('empty discovery and pagination remain distinct from failed authority', async ({
  page,
  context,
}) => {
  const ui = organizationUi()
  const email = uniqueEmail('org-empty')
  expect((await signInPreparedBrowserAccount(context.request, email)).status()).toBe(200)
  await ensureAdministrationSession(context, email)
  await page.goto(ui.url())
  await expect(page.getByRole('heading', { name: ui.text('emptyTitle') })).toBeVisible()
  await expectNoAxeViolations(page)
  const login = await directApi('auth/login', { email, password: TEST_PASSWORD })
  for (let index = 0; index < 21; index++)
    prepareAdminOrganization(login.user.id, `Page company ${String(index).padStart(2, '0')}`)
  await page.getByRole('button', { name: ui.text('refresh'), exact: true }).click()
  await expect(page.getByRole('link', { name: new RegExp(ui.open('Page company')) })).toHaveCount(
    20
  )
  await page.getByRole('link', { name: ui.text('next'), exact: true }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(page.getByRole('link', { name: new RegExp(ui.open('Page company')) })).toHaveCount(1)
  await page.route('**/api/product-access/bootstrap', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        message: 'private diagnostic',
        errorCode: 'INTERNAL_ERROR',
        statusCode: 503,
      }),
    })
  )
  await page.getByRole('button', { name: ui.text('refresh'), exact: true }).click()
  await expect(page.getByText(ui.text('emptyTitle'))).toHaveCount(0)
  await expect(page.getByText('private diagnostic')).toHaveCount(0)
  // Next's route announcer also has role="alert"; assert the application's Alert.
  await expect(page.locator('[data-slot="alert"][role="alert"]')).toBeVisible()
})
