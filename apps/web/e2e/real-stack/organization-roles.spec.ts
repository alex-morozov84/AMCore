import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { DEFAULT_LOCALE } from '@amcore/shared'
import { expect, type Locator, type Request, test } from '@playwright/test'

import { expectNoAxeViolations } from '../shared/axe'
import { activeTarget } from '../support/managed-target.mjs'
import { prepareAdminOrganization } from '../support/organization-account'

import { directApi } from './credential-containment.helpers'
import {
  ensureAdministrationSession,
  signInPreparedBrowserAccount,
  TEST_PASSWORD,
  uniqueEmail,
} from './helpers'
import { organizationUi } from './organization-context.helpers'

// An enabled button can still receive a hover or pointerdown before the click.
async function clickAndMark(button: Locator, mark: string) {
  await button.evaluate((element, name) => {
    element.addEventListener('click', () => performance.mark(name), { capture: true, once: true })
  }, mark)
  await button.click()
}

function startedAfterClick({ url, mark }: { url: string; mark: string }) {
  const click = performance.getEntriesByName(mark, 'mark')[0]
  const request = performance.getEntriesByName(url, 'resource').at(-1)
  return Boolean(click && request && request.startTime >= click.startTime)
}

// Real BFF, real API, real browser: the ready roles list and role page end to end. Uses only the
// active managed test stand and an account created by this test.
test('roles: create, edit, protect an unsaved draft, confirm full control and delete', async ({
  page,
  context,
}) => {
  test.setTimeout(180000)
  const target = activeTarget()
  const catalogue = JSON.parse(
    readFileSync(join(target.snapshot, `apps/web/messages/${DEFAULT_LOCALE}.json`), 'utf8')
  )
  const t = catalogue.organizationRoles
  const nav = catalogue.organizationNav
  const like = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const email = uniqueEmail('roles-ui')
  expect((await signInPreparedBrowserAccount(context.request, email)).status()).toBe(200)
  const login = await directApi('auth/login', { email, password: TEST_PASSWORD })
  const org = prepareAdminOrganization(login.user.id, 'Roles browser proof')
  const failures: string[] = []
  page.on('pageerror', (error) => failures.push(error.name))
  const authorization: string[] = []
  page.on('request', (request) => {
    if (request.headers()['authorization']) authorization.push(request.url())
  })

  await ensureAdministrationSession(context, email, {
    userId: login.user.id,
    organizationId: org.id,
  })

  // List: built-in roles apart, an empty table with its own message.
  const rolesUrl = organizationUi(DEFAULT_LOCALE).url(`/${org.id}/roles`)
  await page.goto(rolesUrl)
  await expect(page.getByRole('region', { name: t.builtinTitle })).toBeVisible()
  await expect(page.getByText(t.customEmpty)).toBeVisible()
  await expectNoAxeViolations(page)

  // Create -> 201 -> the role page opens.
  await page.getByRole('button', { name: t.create }).click()
  await page.getByLabel(t.nameLabel).fill('Browser role')
  const collection =
    new URL(rolesUrl).origin + `/api/product-access/organizations/${org.id}/role-definitions`
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url() === collection
  )
  await page.getByRole('button', { name: t.createSubmit }).click()
  const creation = await created
  expect(creation.status()).toBe(201)
  const roleId: string = (await creation.json()).data.role.id
  expect(roleId).toBeTruthy()
  await expect(page).toHaveURL(rolesUrl + '/' + roleId)
  await expect(page.getByRole('heading', { name: t.capabilitiesTitle })).toBeVisible()
  const group = (name: RegExp) => page.getByRole('group', { name })
  const level = (name: RegExp, label: string) => group(name).getByRole('checkbox', { name: label })

  // Save a preset -> 200, then a full reload shows it from the server.
  await level(like(t.capabilities.organizationRead.label), t.levels.all).click()
  await expect(page.getByText(t.unsaved)).toBeVisible()
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/role-definitions/')
  )
  await page.getByRole('button', { name: t.save }).click()
  expect((await saved).status()).toBe(200)
  await expect(page.getByText(t.saved)).toBeVisible()
  await page.reload()
  await expect(level(like(t.capabilities.organizationRead.label), t.levels.all)).toBeChecked()
  await expectNoAxeViolations(page)

  // An unsaved draft is protected when following a link; staying keeps it.
  await level(like(t.capabilities.organizationUpdate.label), t.levels.own).click()
  await page
    .getByRole('navigation', { name: nav.sections })
    .getByRole('link', { name: nav.members })
    .click()
  await expect(page.getByRole('alertdialog', { name: t.leaveTitle })).toBeVisible()
  await page.getByRole('button', { name: t.leaveStay }).click()
  await expect(level(like(t.capabilities.organizationUpdate.label), t.levels.own)).toBeChecked()
  await page.getByRole('button', { name: t.discard }).click()
  await expect(level(like(t.capabilities.organizationUpdate.label), t.levels.own)).not.toBeChecked()

  // Full control needs an explicit confirmation; cancelling sends nothing.
  await level(like(t.capabilities.teamAccessManagement.label), t.levels.all).click()
  let writes = 0
  page.on('request', (r) => r.method() === 'PATCH' && (writes += 1))
  await page.getByRole('button', { name: t.save }).click()
  await expect(page.getByRole('alertdialog', { name: t.fullControlTitle })).toBeVisible()
  await page.getByRole('button', { name: t.cancel }).click()
  expect(writes).toBe(0)
  await page.getByRole('button', { name: t.save }).click()
  await page.getByRole('button', { name: t.fullControlConfirm }).click()
  await expect(page.getByText(t.saved)).toBeVisible()

  // Delete the empty role through the real transport; then the list is empty again.
  const deletion = `${collection}/${roleId}/deletion`
  const roleWrites: Request[] = []
  const reads: Request[] = []
  let committed = false
  page.on('response', (r) => {
    if (r.request().method() === 'POST' && r.url() === deletion && r.status() === 200)
      committed = true
  })
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (request.method() !== 'GET' && pathname.includes('/role-definitions'))
      roleWrites.push(request)
    if (committed && request.method() === 'GET' && pathname.endsWith('/role-definitions'))
      reads.push(request)
  })
  const readList = async (index: number) => {
    await expect.poll(() => reads.length).toBe(index + 1)
    const request = reads[index]!
    const url = new URL(request.url())
    expect(url.origin + url.pathname).toBe(collection)
    const query = url.searchParams
    expect(query.get('limit')).toBe('20')
    expect(query.get('page')).toBe('1')
    expect(query.get('search')).toBe('')
    const response = await request.response()
    if (!response) throw new Error('Role list request failed')
    return response
  }
  await page.getByRole('button', { name: t.delete }).click()
  const dialog = page.getByRole('dialog', { name: t.deleteTitle })
  await expect(dialog).toBeVisible()
  expect(roleWrites.length).toBe(0)
  const deleted = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url() === deletion
  )
  await clickAndMark(dialog.getByRole('button', { name: t.deleteConfirm }), 'confirm-role-deletion')
  const removed = await deleted
  expect(removed.status()).toBe(200)
  expect(removed.request() === roleWrites[0]).toBe(true)
  await expect(page).toHaveURL(rolesUrl)
  const empty = page.getByText(t.customEmpty)
  let list = await readList(0)
  const limited = list.status() === 429
  if (limited) {
    expect((await list.json()).errorCode).toBe('RATE_LIMIT_EXCEEDED')
    expect(list.headers()['retry-after']).toMatch(/^[1-9]\d*$/)
    await expect(page.getByText(t.readUnavailable, { exact: true })).toBeVisible()
    await expect(empty).toHaveCount(0)
    const retry = page.getByRole('button', { name: t.retry, exact: true })
    await expect(retry).toBeEnabled()
    expect(reads.length).toBe(1)
    await clickAndMark(retry, 'retry-role-list')
    list = await readList(1)
  }
  expect(list.status()).toBe(200)
  await expect(page.getByRole('region', { name: t.builtinTitle })).toBeVisible()
  await expect(empty).toBeVisible()
  expect(
    await page.evaluate(startedAfterClick, { url: deletion, mark: 'confirm-role-deletion' })
  ).toBe(true)
  if (limited)
    expect(
      await page.evaluate(startedAfterClick, { url: list.url(), mark: 'retry-role-list' })
    ).toBe(true)
  expect(reads.length).toBe(limited ? 2 : 1)
  expect(roleWrites.length).toBe(1)

  expect(failures).toEqual([])
  expect(authorization).toEqual([])
})
