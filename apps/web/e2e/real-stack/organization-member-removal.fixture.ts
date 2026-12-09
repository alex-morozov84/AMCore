import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { type CatalogueLocale } from '@amcore/shared'
import { type BrowserContext, expect, type Page } from '@playwright/test'

import { activeTarget, guardedSql } from '../support/managed-target.mjs'
import { prepareAdminOrganization } from '../support/organization-account'
import { preparePasswordAccount } from '../support/password-account'

import { directApi } from './credential-containment.helpers'
import {
  ensureAdministrationSession,
  signInPreparedBrowserAccount,
  TEST_PASSWORD,
  uniqueEmail,
} from './helpers'
import { organizationUi } from './organization-context.helpers'

/** Every caller owns a fresh organization and accounts; no serial cross-test state. */
export async function removalFixture(page: Page, context: BrowserContext, colleagueAdmin = false) {
  const target = activeTarget()
  const email = uniqueEmail('remove-admin')
  expect((await signInPreparedBrowserAccount(context.request, email)).status()).toBe(200)
  const admin = await directApi('auth/login', { email, password: TEST_PASSWORD })
  const org = prepareAdminOrganization(admin.user.id, 'Removal browser proof')
  const colleagueEmail = uniqueEmail('remove-colleague')
  const colleagueId = await preparePasswordAccount(colleagueEmail, TEST_PASSWORD)
  const memberId = `c${randomUUID().replaceAll('-', '').slice(0, 24)}`
  guardedSql(
    `INSERT INTO core.org_members (id,"userId","organizationId") VALUES (:'member',:'user',:'org');
    INSERT INTO core.member_roles (id,"memberId","roleId") SELECT :'link',:'member',id FROM core.roles WHERE name=:'role' AND "isSystem"=true;
    UPDATE core.organizations SET "aclVersion"="aclVersion"+1 WHERE id=:'org';`,
    {
      member: memberId,
      user: colleagueId,
      org: org.id,
      role: colleagueAdmin ? 'ADMIN' : 'MEMBER',
      link: `c${randomUUID().replaceAll('-', '').slice(0, 24)}`,
    }
  )
  await ensureAdministrationSession(context, email)
  let catalogue: Record<string, Record<string, string>>
  const readCatalogue = (locale: CatalogueLocale): Record<string, Record<string, string>> =>
    JSON.parse(readFileSync(join(target.snapshot, `apps/web/messages/${locale}.json`), 'utf8'))
  const visit = async (locale: CatalogueLocale) => {
    catalogue = readCatalogue(locale)
    await page.goto(organizationUi(locale).url(`/${org.id}/members`))
    await expect(
      page.getByRole('heading', { name: 'Removal browser proof', exact: true })
    ).toBeVisible()
    return catalogue
  }
  const open = async (person: string) => {
    const trigger = page
      .getByRole('button', {
        name: catalogue.organizationMembers!.actionFor!.replace('{name}', person),
        exact: true,
      })
      .filter({ visible: true })
    await expect(trigger).toBeEnabled()
    await trigger.click()
    await page
      .getByRole('menuitem', { name: catalogue.organizationMembers!.remove, exact: true })
      .click()
    await expect(page.getByRole('alertdialog')).toBeVisible()
  }
  const storedMembers = () =>
    guardedSql(
      'SELECT id FROM core.org_members WHERE "organizationId"=:\'org\' AND "userId"=:\'user\' ORDER BY id;',
      { org: org.id, user: colleagueId }
    ).trim()
  const storedOrganizationMembers = () =>
    guardedSql(
      'SELECT id, "userId" FROM core.org_members WHERE "organizationId"=:\'org\' ORDER BY id;',
      { org: org.id }
    ).trim()
  return {
    email,
    admin,
    org,
    colleagueEmail,
    memberId,
    visit,
    open,
    storedMembers,
    storedOrganizationMembers,
    readCatalogue,
    target,
  }
}
