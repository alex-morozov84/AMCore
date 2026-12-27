import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { DEFAULT_LOCALE, localizedFrontendUrl, productAdminPath } from '@amcore/shared'
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test'

import { expectNoAxeViolations } from '../shared/axe'
import { closeCredentialPage } from '../shared/credential-artifacts'
import { observeContextReads, saveContextDiagnostics } from '../support/context-read-diagnostics'
import { activeTarget, guardedSql } from '../support/managed-target.mjs'
import { prepareAdminOrganization } from '../support/organization-account'
import { preparePasswordAccount } from '../support/password-account'
import { colleagueCanUseAdmin, selfServiceCreation } from '../support/product-expectations'

import { directApi } from './credential-containment.helpers'
import {
  browserCredentialRequest,
  ensureAdministrationSession,
  loginViaUi,
  probeRefusalEvidence,
  productAdministrationOrigin,
  signInPreparedBrowserAccount,
  TEST_PASSWORD,
  uniqueEmail,
} from './helpers'
import { expectConcealedAfterReload } from './key-disclosure'
import { organizationUi } from './organization-context.helpers'

// This declaration follows the spec into discovered CI, including failure/retry.
test.use({
  baseURL: productAdministrationOrigin(),
  trace: 'off',
  screenshot: 'off',
  video: 'off',
})
const ownedContexts: BrowserContext[] = []
let before: Awaited<ReturnType<typeof probeRefusalEvidence>>
let reads: ReturnType<typeof observeContextReads>
let phase = 'journey'
let foreignDocument: Record<string, unknown> | undefined
test.beforeEach(async ({ page }) => {
  foreignDocument = undefined
  before = await probeRefusalEvidence()
  phase = 'journey'
  reads = observeContextReads(page, () => phase)
})
test.afterEach(async ({ context }, info) => {
  try {
    await saveContextDiagnostics(info, 'adoption-authority-counts', {
      before,
      after: await probeRefusalEvidence(),
      reads: await reads(),
      foreignDocument,
    })
  } finally {
    for (const owned of [context, ...ownedContexts.splice(0)]) {
      for (const page of owned.pages()) await closeCredentialPage(page, info)
      if (owned !== context) await owned.close()
    }
  }
})

async function safeApi(path: string, body?: object, credential?: string) {
  try {
    return await directApi(path, body, credential)
  } catch {
    throw new Error('Adoption fixture request failed; credential diagnostics omitted')
  }
}
async function keyStatus(secret: string, organizationId: string) {
  try {
    return (
      await fetch(
        `http://127.0.0.1:${activeTarget().ports.api}/api/v1/organizations/${organizationId}`,
        {
          headers: { authorization: `Bearer ${secret}` },
          redirect: 'error',
        }
      )
    ).status
  } catch {
    throw new Error('Adoption key probe failed; credential diagnostics omitted')
  }
}
const count = (query: string, vars: Record<string, string>) =>
  Number(guardedSql(query, vars).trim())
async function memberAction(
  page: Page,
  messages: Record<string, string>,
  email: string,
  action: string
) {
  const button = page
    .getByRole('button', { name: messages.actionFor!.replace('{name}', email), exact: true })
    .filter({ visible: true })
  await expect(button).toBeEnabled()
  await button.click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

async function adoptionOwner(context: BrowserContext) {
  const target = activeTarget()
  const ui = organizationUi()
  const messages = JSON.parse(
    readFileSync(join(target.snapshot, `apps/web/messages/${DEFAULT_LOCALE}.json`), 'utf8')
  )
  const email = uniqueEmail('adopter-owner')
  expect((await signInPreparedBrowserAccount(context.request, email)).status()).toBe(200)
  const owner = await safeApi('auth/login', { email, password: TEST_PASSWORD })
  const identity = await context.request.get(new URL('/api/auth/me', target.origins.product).href)
  expect(identity.status()).toBe(200)
  expect((await identity.json()).user.id).toBe(owner.user.id)
  await ensureAdministrationSession(context, email)
  const adminIdentity = await context.request.get(
    new URL('/api/auth/me', productAdministrationOrigin()).href
  )
  expect(adminIdentity.status()).toBe(200)
  expect((await adminIdentity.json()).user.id).toBe(owner.user.id)
  return { target, ui, messages, email, owner }
}

async function adoptionTeam(context: BrowserContext) {
  const base = await adoptionOwner(context)
  const created = prepareAdminOrganization(base.owner.user.id, 'Adopter Alpha')
  const org = created.id as string
  const colleagueEmail = uniqueEmail('adopter-second-admin')
  const colleague = {
    id: await preparePasswordAccount(colleagueEmail, TEST_PASSWORD),
    email: colleagueEmail,
  }
  const membership = `c${randomUUID().replaceAll('-', '').slice(0, 24)}`
  guardedSql(
    `INSERT INTO core.org_members(id,"userId","organizationId") VALUES (:'member',:'user',:'org');
    INSERT INTO core.member_roles(id,"memberId","roleId") SELECT :'link',:'member',id FROM core.roles WHERE name='ADMIN' AND "isSystem"=true AND "organizationId" IS NULL;
    UPDATE core.organizations SET "aclVersion"="aclVersion"+1 WHERE id=:'org';`,
    {
      member: membership,
      user: colleague.id,
      org,
      link: `c${randomUUID().replaceAll('-', '').slice(0, 24)}`,
    }
  )
  return { ...base, org, colleagueEmail, colleague, membership }
}

const selectionTitle = selfServiceCreation
  ? 'adoption creates and selects organizations'
  : 'adoption selects two prepared organizations and returns to the first'
const selectionDetails = selfServiceCreation
  ? {}
  : { annotation: { type: 'case-id', description: 'prepared-organization-selection' } }
test(selectionTitle, selectionDetails, async ({ page, context }) => {
  const { ui, messages, owner } = await adoptionOwner(context)
  const creation = messages.organizationCreation
  const expectLoaded = () =>
    expect(page.getByRole('status').filter({ hasText: ui.text('loaded') })).toHaveText(
      ui.text('loaded')
    )
  if (selfServiceCreation) {
    expect(
      count('SELECT count(*) FROM core.org_members WHERE "userId"=:\'actor\';', {
        actor: owner.user.id,
      })
    ).toBe(0)
    await page.goto(ui.path())
    await expectLoaded()
    await expect(page.getByText(ui.text('emptyTitle'), { exact: true })).toBeVisible()
  }
  async function createOrganization(name: string) {
    if (!selfServiceCreation) return prepareAdminOrganization(owner.user.id, name).id
    await page.getByRole('button', { name: creation.create, exact: true }).click()
    const field = page.getByLabel(creation.name, { exact: true })
    await expect(field).toBeFocused()
    await field.fill(name)
    await expect(field).toHaveValue(name)
    await expect(page.getByLabel(creation.slug, { exact: true })).toHaveValue('')
    const reply = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' && r.url().endsWith('/api/product-access/organizations')
    )
    await page.getByRole('button', { name: creation.create, exact: true }).click()
    const response = await reply
    expect(response.status()).toBe(201)
    const result = await response.json()
    await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible()
    await expectLoaded()
    return result.data.id as string
  }
  const org = await createOrganization('Adopter Alpha')
  if (selfServiceCreation) {
    await page.getByRole('link', { name: ui.text('all'), exact: true }).click()
    await expect(page).toHaveURL(/view=list/)
    await expectLoaded()
    await expect(page.getByRole('link', { name: ui.open('Adopter Alpha') })).toBeVisible()
  }
  const second = await createOrganization('Adopter Beta')
  await page.goto(ui.path())
  await expectLoaded()
  await expect(page.getByRole('link', { name: ui.open('Adopter Alpha') })).toBeVisible()
  await expect(page.getByRole('link', { name: ui.open('Adopter Beta') })).toBeVisible()
  await page.getByRole('link', { name: ui.open('Adopter Beta') }).click()
  await expect(
    page.getByRole('heading', { name: 'Adopter Beta', exact: true, level: 1 })
  ).toBeVisible()
  await expectLoaded()
  expect(new URL(page.url()).pathname).toBe(ui.path(`/${second}`))
  phase = 'return-to-alpha'
  await page.goto(ui.path(`/${org}`))
  await expectLoaded()
  await expect(page.getByRole('heading', { name: 'Adopter Beta', exact: true })).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'Adopter Alpha', exact: true, level: 1 })
  ).toBeVisible()
  await expect(page.getByRole('button', { name: ui.text('refresh'), exact: true })).toBeEnabled()
})

test('adoption denies foreign documents and API without exposing data', async ({
  page,
  context,
}) => {
  const { ui, messages } = await adoptionOwner(context)
  // A real separate account/organization provides the foreign target, not a random missing ID.
  const outsiderEmail = uniqueEmail('adopter-foreign')
  const outsiderId = await preparePasswordAccount(outsiderEmail, TEST_PASSWORD)
  const foreign = prepareAdminOrganization(outsiderId, 'Foreign tenant')
  const foreignResponse = await page.goto(ui.path(`/${foreign.id}/members`))
  foreignDocument = {
    status: foreignResponse?.status(),
    redirected: Boolean(foreignResponse?.request().redirectedFrom()),
    unavailableVisible: await page
      .getByText(ui.adminText('unavailableTitle'), { exact: true })
      .isVisible(),
    foreignNameVisible: await page.getByText('Foreign tenant', { exact: true }).isVisible(),
  }
  expect([200, 403, 404]).toContain(foreignResponse!.status())
  await expect(page).toHaveURL(ui.path(`/${foreign.id}/members`))
  await expect(
    page.getByRole('heading', { name: messages.productAdmin.unavailableTitle, exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: messages.productAdmin.allOrganizations, exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: messages.productAdmin.visitSite, exact: true })
  ).toBeVisible()
  await expect(page.getByText('Foreign tenant', { exact: true })).toHaveCount(0)
  await expect(page.getByText(outsiderEmail, { exact: true })).toHaveCount(0)
  foreignDocument!.unavailableVisible = true
  foreignDocument!.foreignNameVisible = false
  const bootstrap = await context.request.get('/api/product-access/bootstrap')
  expect(bootstrap.status()).toBe(200)
  const { binding } = await bootstrap.json()
  expect(typeof binding).toBe('string')
  expect(binding.length).toBeGreaterThan(0)
  const headers = { origin: productAdministrationOrigin(), 'X-AMCore-Context-Session': binding }
  const beforeForeign = count(
    'SELECT count(*) FROM core.audit_log WHERE "organizationId"=:\'org\';',
    { org: foreign.id }
  )
  expect(
    [403, 404].includes(
      (
        await context.request.get(`/api/product-access/organizations/${foreign.id}/members`, {
          headers,
        })
      ).status()
    )
  ).toBe(true)
  expect(
    [403, 404].includes(
      (
        await context.request.patch(
          `/api/product-access/organizations/${foreign.id}/members/${outsiderId}/roles`,
          {
            headers,
            data: {
              expectedMemberId: guardedSql(
                'SELECT id FROM core.org_members WHERE "organizationId"=:\'org\';',
                { org: foreign.id }
              ).trim(),
              expectedAclVersion: 0,
              roleIds: [],
            },
          }
        )
      ).status()
    )
  ).toBe(true)
  expect(
    count('SELECT count(*) FROM core.audit_log WHERE "organizationId"=:\'org\';', {
      org: foreign.id,
    })
  ).toBe(beforeForeign)
})

test('adoption assigns a custom role and records the actual actor', async ({ page, context }) => {
  const { ui, messages, owner, org, colleagueEmail, colleague, membership } =
    await adoptionTeam(context)
  const members = messages.organizationMembers
  const roles = messages.organizationRoles
  await page.goto(ui.path(`/${org}`))
  const nav = page.getByRole('navigation', { name: messages.organizationNav.sections })
  await nav.getByRole('link', { name: messages.organizationNav.roles, exact: true }).click()
  await page.getByRole('button', { name: roles.create, exact: true }).click()
  await page.getByLabel(roles.nameLabel, { exact: true }).fill('Adopter reader')
  await page.getByRole('button', { name: roles.createSubmit, exact: true }).click()
  await expect(page).toHaveURL(/\/roles\/[A-Za-z0-9_-]+$/)
  const roleId = new URL(page.url()).pathname.split('/').at(-1)!
  const group = page.getByRole('group', {
    name: new RegExp(roles.capabilities.organizationRead.label),
  })
  await group.getByRole('checkbox', { name: roles.levels.all, exact: true }).check()
  await page.getByRole('button', { name: roles.save, exact: true }).click()
  await expect(page.getByText(roles.saved, { exact: true })).toBeVisible()
  await nav.getByRole('link', { name: messages.organizationNav.members, exact: true }).click()
  await memberAction(page, members, colleagueEmail, members.edit)
  // Interactive toasts also use role=dialog; target the editor by its accessible name.
  const roleDialog = page.getByRole('dialog', { name: members.edit, exact: true })
  await roleDialog.getByRole('checkbox', { name: 'Adopter reader', exact: true }).check()
  const savedRoles = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      response.url().endsWith(`/members/${colleague.id}/roles`)
  )
  await roleDialog.getByRole('button', { name: members.save, exact: true }).click()
  expect((await savedRoles).status()).toBe(200)
  await expect(roleDialog).toHaveCount(0)
  expect(
    count(
      'SELECT count(*) FROM core.member_roles WHERE "memberId"=:\'member\' AND "roleId"=:\'role\';',
      { member: membership, role: roleId }
    )
  ).toBe(1)
  const audit = JSON.parse(
    guardedSql(
      `SELECT json_build_object('actor',"actorId",'target',"targetId",'metadata',metadata) FROM core.audit_log
    WHERE action='org.member_roles_changed' AND "organizationId"=:'org' AND "targetId"=:'user' ORDER BY "createdAt" DESC LIMIT 1;`,
      { org, user: colleague.id }
    ).trim()
  )
  expect(audit).toMatchObject({
    actor: owner.user.id,
    target: colleague.id,
    metadata: {
      actorCredentialType: 'jwt',
      memberId: membership,
      addedCount: 1,
      removedCount: 0,
      source: 'replace',
    },
  })
  await memberAction(page, members, colleagueEmail, members.access)
  await expect(page.getByRole('dialog').getByRole('heading').first()).toBeVisible()
  await page.keyboard.press('Escape')
})

test('adoption issues, reads and revokes an invitation in one journey', async ({
  page,
  context,
}) => {
  const { ui, messages, owner } = await adoptionOwner(context)
  const created = prepareAdminOrganization(owner.user.id, 'Adopter Alpha')
  await page.goto(ui.path(`/${created.id}`))
  const nav = page.getByRole('navigation', { name: messages.organizationNav.sections })
  const invitation = messages.organizationInvitations
  await nav.getByRole('link', { name: messages.organizationNav.invitations, exact: true }).click()
  await page.getByRole('button', { name: invitation.invite, exact: true }).click()
  const recipient = uniqueEmail('adopter-invite')
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: invitation.email, exact: true })
    .fill(recipient)
  const issued = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/invites')
  )
  await page
    .getByRole('dialog')
    .getByRole('button', { name: invitation.invite, exact: true })
    .click()
  expect((await issued).status()).toBe(202)
  const invitationRow = page.getByRole('row').filter({ hasText: recipient })
  await expect(invitationRow).toBeVisible()
  await invitationRow
    .getByRole('button', {
      name: invitation.actionFor
        .replace('{action}', invitation.actions)
        .replace('{email}', recipient),
      exact: true,
    })
    .click()
  await page
    .getByRole('menuitem', {
      name: invitation.actionFor
        .replace('{action}', invitation.revoke)
        .replace('{email}', recipient),
      exact: true,
    })
    .click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: invitation.revoke, exact: true })
    .click()
  await expect(invitationRow).toHaveCount(0)
})

async function expectColleagueDenied(staff: BrowserContext, email: string) {
  const origin = productAdministrationOrigin()
  expect(origin).not.toBe(activeTarget().origins.product)
  const page = await staff.newPage()
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => r.url() === `${origin}/api/product-admin/auth/login` && r.request().method() === 'POST'
    ),
    loginViaUi(page, email, { origin }),
  ])
  // Playwright's JSON parse error can include the entire credential body.
  let matches: boolean
  try {
    const data = response.request().postDataJSON()
    matches = data?.email === email && data?.password === TEST_PASSWORD
  } catch {
    throw new Error('Invalid staff login body')
  }
  expect(matches).toBe(true)
  expect(response.status()).toBe(403)
  expect((await response.json()).errorCode).not.toBe('AUTH_ORIGIN_REJECTED')
  const cookies = await staff.cookies(origin)
  expect(cookies.some((c) => c.name === '__Host-amcore_staff_session')).toBe(false)
  const profile = await staff.request.get(`${origin}/api/auth/me`, { maxRedirects: 0 })
  expect(profile.status()).toBe(401)
}

async function issueColleagueKey(browser: Browser, team: Awaited<ReturnType<typeof adoptionTeam>>) {
  const { colleagueEmail, org, target, messages } = team
  // This context is registered for failure-DOM cleanup before its first credential-bearing step.
  const staff = await browser.newContext()
  ownedContexts.push(staff)
  if (!colleagueCanUseAdmin) {
    const auth = await safeApi('auth/login', { email: colleagueEmail, password: TEST_PASSWORD })
    expect(auth.user.id).toBe(team.colleague.id)
    await expectColleagueDenied(staff, colleagueEmail)
    const result = await safeApi(
      'api-keys',
      { name: 'Adopter export', organizationId: org, scopes: ['read:Organization'] },
      auth.accessToken
    )
    return result.key as string
  }
  const roles = messages.organizationRoles
  expect(
    (
      await browserCredentialRequest(staff.request, `${target.origins.product}/api/auth/login`, {
        headers: { origin: target.origins.product },
        data: { email: colleagueEmail, password: TEST_PASSWORD },
      })
    ).status()
  ).toBe(200)
  await ensureAdministrationSession(staff, colleagueEmail)
  const staffPage = await staff.newPage()
  await staffPage.goto(
    localizedFrontendUrl(
      productAdministrationOrigin(),
      DEFAULT_LOCALE,
      `${productAdminPath('/settings/api-keys')}?organizationId=${org}`
    )
  )
  const keys = messages.ownApiKeys
  await staffPage.getByRole('button', { name: keys.create, exact: true }).click()
  const dialog = staffPage.locator('[data-slot=dialog-content]')
  await dialog.locator('button').filter({ hasText: keys.selectOrganization }).click()
  await staffPage
    .locator(`div[aria-label="${keys.selectOrganization}"]`)
    .getByRole('option')
    .filter({ hasText: 'Adopter Alpha' })
    .click()
  await dialog.getByLabel(keys.name, { exact: true }).fill('Adopter export')
  await dialog
    .getByRole('checkbox', { name: roles.capabilities.organizationRead.label, exact: true })
    .check()
  await dialog.getByRole('button', { name: keys.create, exact: true }).click()
  const input = dialog.getByRole('textbox', { name: keys.secret, exact: true })
  await expect.poll(async () => (await input.inputValue()).startsWith('amcore_live_')).toBe(true)
  const secret = await input.inputValue()
  expect(await keyStatus(secret, org)).toBe(200)
  await dialog.getByRole('button', { name: keys.saved, exact: true }).click()
  await expectConcealedAfterReload(staffPage, 'Adopter export', 'Adopter Alpha', secret)
  return secret
}
const removalTitle = colleagueCanUseAdmin
  ? 'adoption revokes member keys on removal and protects the last administrator'
  : 'adoption revokes an API-issued key on removal and protects the last administrator'
const removalDetails = colleagueCanUseAdmin
  ? {}
  : { annotation: { type: 'case-id', description: 'api-issued-key-removal' } }
test(removalTitle, removalDetails, async ({ page, context, browser }) => {
  const team = await adoptionTeam(context)
  const { ui, messages, email, org, colleagueEmail, colleague, membership } = team
  const members = messages.organizationMembers
  const removal = messages.memberRemoval
  const secret = await issueColleagueKey(browser, team)
  expect(await keyStatus(secret, org)).toBe(200)
  await page.goto(ui.path(`/${org}/members`))
  await memberAction(page, members, colleagueEmail, members.apiKeys)
  await expect(page.getByRole('dialog').getByText('Adopter export', { exact: true })).toBeVisible()
  expect(await page.content().then((html) => html.includes(secret))).toBe(false)
  await page.keyboard.press('Escape')
  // Ordinary removal has no retained key-reader for the membership being removed.
  await page.reload()
  let deletes = 0
  page.on('request', (r) => {
    if (r.method() === 'DELETE' && r.url().includes('/members/')) deletes++
  })
  await memberAction(page, members, colleagueEmail, members.remove)
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: removal.cancel, exact: true })
    .click()
  expect(deletes).toBe(0)
  await memberAction(page, members, colleagueEmail, members.remove)
  await expect(page.getByRole('alertdialog')).toContainText(removal.warning)
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: removal.confirm, exact: true })
    .click()
  await expect(
    page.locator('[data-slot="toast-title"]').getByText(removal.success, { exact: true })
  ).toBeVisible()
  await expect(page.getByTestId('member-removal-notice')).toHaveCount(0)
  expect(deletes).toBe(1)
  expect(
    count("SELECT count(*) FROM core.org_members WHERE id=:'member';", { member: membership })
  ).toBe(0)
  expect(
    count(
      'SELECT count(*) FROM core.api_keys WHERE "userId"=:\'user\' AND "organizationId"=:\'org\' AND "revokedAt" IS NOT NULL AND "keyHash" IS NULL AND salt IS NULL;',
      { user: colleague.id, org }
    )
  ).toBe(1)
  expect(await keyStatus(secret, org)).toBe(401)
  const removalAudit = JSON.parse(
    guardedSql(
      `SELECT metadata FROM core.audit_log WHERE action='organization.member_removed' AND "organizationId"=:'org' AND "targetId"=:'user';`,
      { org, user: colleague.id }
    ).trim()
  )
  expect(removalAudit).toMatchObject({
    memberId: membership,
    selectedKeyCount: 1,
    revokedKeyCount: 1,
    reason: 'membership_removed',
  })
  const committed = count(
    "SELECT count(*) FROM core.audit_log WHERE action='organization.member_removed' AND \"organizationId\"=:'org';",
    { org }
  )
  await page.reload()
  expect(
    count(
      "SELECT count(*) FROM core.audit_log WHERE action='organization.member_removed' AND \"organizationId\"=:'org';",
      { org }
    )
  ).toBe(committed)
  await memberAction(page, members, email, members.remove)
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: removal.confirm, exact: true })
    .click()
  await expect(page.getByText(removal.lastAdmin, { exact: true })).toBeVisible()
  await expectNoAxeViolations(page)
})
