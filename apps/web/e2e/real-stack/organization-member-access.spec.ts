import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { DEFAULT_LOCALE } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { expectNoAxeViolations } from '../shared/axe'
import { activeTarget, guardedSql } from '../support/managed-target.mjs'
import { prepareAdminOrganization } from '../support/organization-account'
import { preparePasswordAccount } from '../support/password-account'

import { directApi } from './credential-containment.helpers'
import { ensureAdministrationSession, loginViaUi, TEST_PASSWORD, uniqueEmail } from './helpers'
import { organizationUi } from './organization-context.helpers'

// Real BFF, real API, real browser: the access explanation of a member who holds the built-in ADMIN
// role and a custom role that denies editing the name. Uses only the active managed test stand.
test('member access: roles, decisions, a veto with its cause, a failed read and recovery', async ({
  page,
  context,
}) => {
  test.setTimeout(180000)
  const target = activeTarget()
  const catalogue = JSON.parse(
    readFileSync(join(target.snapshot, `apps/web/messages/${DEFAULT_LOCALE}.json`), 'utf8')
  )
  const t = catalogue.memberAccess
  const capabilities = catalogue.organizationRoles.capabilities
  const email = uniqueEmail('member-access')
  const userId = await preparePasswordAccount(email, TEST_PASSWORD)
  const org = prepareAdminOrganization(userId, 'Access browser proof')
  const id = (label: string) => `c${randomUUID().replaceAll('-', '').slice(0, 24)}${label}`
  guardedSql(
    `INSERT INTO core.roles (id, name, "organizationId", "isSystem") VALUES (:'role', 'Auditor', :'org', false);
 INSERT INTO core.permissions (id, action, subject, fields, inverted, "organizationId") VALUES (:'perm', 'update', 'Organization', ARRAY['name'], true, :'org');
 INSERT INTO core.role_permissions ("roleId", "permissionId") VALUES (:'role', :'perm');
 INSERT INTO core.member_roles (id, "memberId", "roleId") SELECT :'link', id, :'role' FROM core.org_members WHERE "userId" = :'user' AND "organizationId" = :'org';
 UPDATE core.organizations SET "aclVersion" = "aclVersion" + 1 WHERE id = :'org';`,
    {
      org: org.id,
      user: userId,
      role: id('r'),
      perm: id('p'),
      link: id('l'),
    }
  )
  const openAccess = async () => {
    await page
      .getByRole('button', {
        name: catalogue.organizationMembers.actionFor.replace('{name}', email),
      })
      .filter({ visible: true })
      .click()
    await page
      .getByRole('menuitem', { name: catalogue.organizationMembers.access, exact: true })
      .click()
  }
  const failures: string[] = []
  page.on('pageerror', (error) => failures.push(error.name))
  await loginViaUi(page, email)
  await ensureAdministrationSession(context, email)
  await page.goto(organizationUi(DEFAULT_LOCALE).url(`/${org.id}/members`))
  await openAccess()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: t.title })).toBeVisible()
  await expect(dialog.getByText('Auditor').first()).toBeVisible()
  await expect(dialog.getByText('ADMIN').first()).toBeVisible()
  await expect(dialog.getByText(capabilities.teamAccessManagement.label)).toBeVisible()
  await expect(dialog.getByText(t.baselineNote)).toBeVisible()
  // The custom role vetoes editing the name; the row says who would allow it and who blocks it.
  const nameRow = dialog
    .getByRole('listitem')
    .filter({ hasText: capabilities.organizationUpdate.label })
    .filter({ hasText: t.fields.name })
  await expect(nameRow).toContainText(t.blocked)
  await expect(nameRow).toContainText('Auditor')
  await nameRow.getByText(t.whyTitle).click()
  await expect(nameRow).toContainText(t.why.denyWins)
  await expect(dialog.getByText(t.vetoed)).toBeVisible()
  await expectRenameDenied(email, org)
  await expectNoAxeViolations(page)

  // A failed read hides the answer and offers a retry; the next successful read restores it.
  await dialog.getByRole('button', { name: t.close }).click()
  await expect(dialog).toHaveCount(0)
  await page.route('**/api/product-access/organizations/*/members/*/access', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ statusCode: 503, errorCode: 'ROLE_ACCESS_UNAVAILABLE', message: 'x' }),
    })
  )
  // A reopened fresh result is cached; reload to test an actual initial-read outage.
  await page.reload()
  await openAccess()
  await expect(page.getByText(t.unavailable)).toBeVisible()
  await expect(page.getByText(capabilities.teamAccessManagement.label)).toHaveCount(0)
  await page.unroute('**/api/product-access/organizations/*/members/*/access')
  await page.getByRole('button', { name: t.retry }).click()
  await expect(page.getByText(capabilities.teamAccessManagement.label)).toBeVisible()
  expect(failures).toEqual([])
})

async function expectRenameDenied(email: string, organization: { id: string; name: string }) {
  const { accessToken } = await directApi('auth/login', { email, password: TEST_PASSWORD })
  const path = `organizations/${organization.id}`
  const before = await directApi(path, undefined, accessToken)
  expect(before.name).toBe(organization.name)

  const response = await fetch(`http://127.0.0.1:${activeTarget().ports.api}/api/v1/${path}`, {
    method: 'PATCH',
    redirect: 'error',
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Forbidden rename' }),
  })
  expect(response.status).toBe(403)
  const after = await directApi(path, undefined, accessToken)
  expect(after.name).toBe(organization.name)
}
