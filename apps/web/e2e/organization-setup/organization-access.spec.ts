import { DEFAULT_LOCALE, PRODUCT_ADMIN_CONFIG } from '@amcore/shared'
import { expect, type Page, test } from '@playwright/test'

import { acceptAdministrator } from '../organization-provisioning/recipient'
import { registerViaUi } from '../real-stack/helpers'
import { organizationUi } from '../real-stack/organization-context.helpers'
import { isProductHome, messages, productPath } from '../shared/product-settings'
import { inviteFromPanel } from '../support/invite-from-panel'
import { activeTarget, guardedSql } from '../support/managed-target.mjs'
import {
  accessAccountStatus,
  proveSetupMailbox,
  SETUP_PASSWORD,
  setupCommand,
} from '../support/organization-setup'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

const owner = 'first-admin@e2e.amcore.test'
const employee = 'employee@e2e.amcore.test'
const name = 'Example team'

async function establish(page: Page) {
  expect(setupCommand('status').state).toBe('eligible-empty')
  const prepared = setupCommand('prepare-account', { email: owner, locale: DEFAULT_LOCALE })
  expect(prepared).toMatchObject({ status: 'created', emailVerified: false })
  const { userId } = prepared
  await proveSetupMailbox(page, owner)
  expect(accessAccountStatus(userId)).toEqual({
    userId,
    emailVerified: true,
    state: 'eligible-empty',
  })
  const result = setupCommand('bootstrap', { name, slug: 'example-team', adminUserId: userId })
  expect(result).toMatchObject({ status: 'created', ids: { userId } })
  expect(setupCommand('status')).toMatchObject({ state: 'completed-intact', ids: result.ids })
  return result.ids as { organizationId: string; userId: string }
}

async function signIn(page: Page, email: string) {
  await page.goto(productPath('/login'))
  await page.getByLabel(messages.auth.email, { exact: true }).fill(email)
  await page.getByLabel(messages.auth.password, { exact: true }).fill(SETUP_PASSWORD)
  await page.getByRole('button', { name: messages.auth.login, exact: true }).click()
  await page.waitForURL((url) => isProductHome(url))
}

function role(user: string, org: string) {
  return guardedSql(
    `SELECT r.name FROM core.org_members m
    JOIN core.member_roles mr ON mr."memberId"=m.id JOIN core.roles r ON r.id=mr."roleId"
    WHERE m."userId"=:'user' AND m."organizationId"=:'org' AND r."isSystem";`,
    { user, org }
  ).trim()
}

async function denied(page: Page, org: string, customer: boolean) {
  const request = page.request
  const bootstrap = await request.get('/api/product-access/bootstrap')
  expect(bootstrap.status()).toBe(200)
  const { binding } = await bootstrap.json()
  const headers = { origin: activeTarget().origins.product, 'X-AMCore-Context-Session': binding }
  const base = '/api/product-access/organizations'
  const policy = await request.get(base + '/creation-policy', { headers })
  expect(policy.status()).toBe(200)
  expect((await policy.json()).data.selfServiceCreationEnabled).toBe(false)
  if (customer) {
    const create = await request.post(base, {
      headers,
      data: { name: 'Another team', slug: 'another-team', operationId: crypto.randomUUID() },
    })
    expect(create.status()).toBe(403)
    expect((await create.json()).errorCode).toBe('ORGANIZATION_CREATION_DISABLED')
  }
  const section = customer ? 'members' : 'invites'
  await page.goto(organizationUi().url(`/${org}/${section}`))
  await expect(
    page.getByRole('heading', { name: messages.productAdmin.unavailableTitle, exact: true })
  ).toBeVisible()
  await expect(page.getByText(employee, { exact: true })).toHaveCount(0)
  const response = await request.get(`${base}/${org}/${section}`, { headers })
  expect([403, 404]).toContain(response.status())
  const body = await response.text()
  expect([employee, owner, name].some((value) => body.includes(value))).toBe(false)
}

test('open signup admits customers while only the appointed administrator can invite staff', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(240000)
  const target = activeTarget()
  if (target.fixtureProfile !== 'organization-access' || PRODUCT_ADMIN_CONFIG.mode !== 'path')
    throw new Error('Use the organization-access fixture with a path panel')
  const origin = target.origins.product
  const policy = await request.get(new URL('/api/v1/auth/signup-policy', target.origins.api).href)
  expect(policy.status()).toBe(200)
  expect((await policy.json()).publicSignupEnabled).toBe(true)
  const ids = await establish(page)
  const org = ids.organizationId
  const admin = await browser.newPage({ baseURL: origin, serviceWorkers: 'block' })
  const member = await browser.newPage({ baseURL: origin, serviceWorkers: 'block' })
  const customer = await browser.newPage({ baseURL: origin, serviceWorkers: 'block' })
  try {
    await signIn(admin, owner)
    const invites = organizationUi().url(`/${org}/invites`)
    await admin.goto(invites)
    await expect(admin.getByRole('heading', { name, exact: true })).toBeVisible()
    await inviteFromPanel(admin, employee)
    const user = await acceptAdministrator(
      browser,
      employee,
      name,
      messages,
      origin,
      DEFAULT_LOCALE
    )
    expect(role(user, org)).toBe('MEMBER')
    await signIn(member, employee)
    await member.goto(organizationUi().url('/' + org))
    await expect(member.getByRole('heading', { name, exact: true })).toBeVisible()
    await denied(member, org, false)
    await registerViaUi(customer, 'customer@e2e.amcore.test')
    await denied(customer, org, true)
    expect(
      guardedSql(`SELECT (SELECT count(*) FROM core.organizations),
      (SELECT count(*) FROM core.org_invites), (SELECT count(*) FROM core.org_members);`).trim()
    ).toBe('1|1|2')
    expect(role(ids.userId, org)).toBe('ADMIN')
    expect(role(user, org)).toBe('MEMBER')
    expect(setupCommand('status')).toMatchObject({ state: 'completed-intact', ids })
    await admin.reload()
    await expect(
      admin.getByRole('button', { name: messages.organizationInvitations.invite, exact: true })
    ).toBeEnabled()
    console.info('Verified team', org, 'on', target.id)
  } finally {
    await Promise.all([admin.close(), member.close(), customer.close()])
  }
})
