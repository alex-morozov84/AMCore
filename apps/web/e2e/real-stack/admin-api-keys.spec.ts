import { randomUUID } from 'node:crypto'

import { SERVED_LOCALES } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { scanAccessibility } from '../shared/axe'
import { requirePathConsole } from '../shared/console-applicability'
import { completeMfaStepUp } from '../shared/mfa-login'
import {
  consolePath,
  isProductHome,
  messages,
  messagesForLocale,
  translate,
} from '../shared/product-settings'
import { guardedSql } from '../support/managed-target.mjs'

import { ageSessionLastAuthAt, getUserId, setSystemRole } from './admin-helpers'
import { loginViaUi, signInPreparedAccount, TEST_PASSWORD, uniqueEmail } from './helpers'

requirePathConsole()

function seedKeys(userId: string) {
  const organizationId = randomUUID()
  const keys = Array.from({ length: 22 }, (_, index) => ({
    id: `c${randomUUID().replaceAll('-', '').slice(0, 24)}`,
    name: `Lifecycle ${String(index).padStart(2, '0')}`,
    shortToken: `fixture-${index}-${organizationId}`,
    age: index,
  }))
  guardedSql(
    `INSERT INTO core.organizations (id,name,slug,"updatedAt") VALUES (:'org','Key review',:'org',now());
 INSERT INTO core.api_keys (id,name,"shortToken","keyHash",salt,scopes,"userId","organizationId","createdAt","expiresAt")
 SELECT id,name,"shortToken",'fake-fixture-verifier','fake-fixture-salt',ARRAY['read:User'],:'user',:'org',now() - (age * interval '1 minute'), NULL
 FROM jsonb_to_recordset(:'keys'::jsonb) AS r(id text,name text,"shortToken" text,age int);`,
    { org: organizationId, user: userId, keys: JSON.stringify(keys) }
  )
  guardedSql(`UPDATE core.api_keys SET "expiresAt" = now() - interval '1 day' WHERE id = :'id';`, {
    id: keys[21]!.id,
  })
  return { keys, organizationId }
}
test('platform key discovery, captured bulk step-up, lifecycle history and responsive access', async ({
  page,
}) => {
  const email = uniqueEmail('keys-admin')
  await signInPreparedAccount(page, email)
  setSystemRole(email, 'SUPER_ADMIN')
  await page.context().clearCookies()
  await loginViaUi(page, email)
  await expect(page).toHaveURL(isProductHome)
  const ownerId = getUserId(email),
    { keys, organizationId } = seedKeys(ownerId)
  await page.goto(
    consolePath(`/api-keys?userId=${ownerId}&organizationId=${organizationId}&limit=20`)
  )
  await expect(
    page.getByRole('heading', { name: messages.console.apiKeys.title, exact: true })
  ).toBeVisible()
  await expect(
    page.getByText(translate('console.apiKeys.total', { count: 22 }), { exact: true })
  ).toBeVisible()
  const search = page.getByRole('textbox', { name: messages.console.apiKeys.searchLabel })
  await search.fill('Lifecycle')
  await expect(page).toHaveURL(/search=Lifecycle/)
  expect(new URL(page.url()).searchParams.get('userId')).toBe(ownerId)
  await page.getByRole('link', { name: messages.console.paginationNext, exact: true }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(page.getByRole('row').filter({ hasText: 'Lifecycle 21' })).toBeVisible()
  await page.goBack()
  await expect(page).not.toHaveURL(/page=2/)
  await expect(page.getByRole('row').filter({ hasText: 'Lifecycle 00' })).toBeVisible()
  await expect(search).toHaveValue('Lifecycle')
  await search.fill('Lifecycle 00')
  await expect(page).toHaveURL(/search=Lifecycle(?:\+|%20)00/)
  await expect(page.getByRole('row').filter({ hasText: 'Lifecycle 00' })).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'Lifecycle 01' })).toHaveCount(0)
  await page.getByRole('checkbox', { name: messages.console.apiKeys.selectPage }).check()
  ageSessionLastAuthAt(email)
  const mutations: number[] = [],
    stepUpBodies: string[] = []
  page.on('response', (response) => {
    if (
      response.url().includes('/api/console/api-keys/') &&
      response.request().method() === 'DELETE'
    )
      mutations.push(response.status())
  })
  await page.route('**/api/console/auth/step-up', async (route) => {
    const response = await route.fetch()
    stepUpBodies.push(await response.text())
    await route.fulfill({ response })
  })
  await page
    .getByRole('button', { name: translate('console.apiKeys.revokeSelected', { count: 1 }) })
    .click()
  const confirm = page.getByRole('alertdialog')
  await expect(confirm).toContainText('Lifecycle 00')
  await confirm.getByRole('button', { name: messages.console.apiKeys.revoke, exact: true }).click()
  const stepUp = page.getByRole('dialog')
  await expect(stepUp).toBeVisible()
  await stepUp.getByLabel(messages.console.loginPassword, { exact: true }).fill(TEST_PASSWORD)
  await stepUp.getByRole('button', { name: messages.console.stepUpSubmit }).click()
  await completeMfaStepUp(page, email)
  await expect(page.getByRole('row').filter({ hasText: 'Lifecycle 00' })).toContainText(
    messages.console.apiKeys.revoked
  )
  await expect(
    page.getByRole('button', { name: messages.console.overviewRefresh, exact: true })
  ).toBeFocused()
  expect(mutations).toEqual([403, 200])
  expect(stepUpBodies.every((body) => !body.includes('accessToken'))).toBe(true)
  expect(
    guardedSql(
      `SELECT count(*) FROM core.api_keys WHERE id=:'id' AND "keyHash" IS NULL AND salt IS NULL AND "revokedAt" IS NOT NULL;`,
      { id: keys[0]!.id }
    ).trim()
  ).toBe('1')
  expect((await scanAccessibility(page)).violations).toEqual([])
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveClass(/dark/)
  expect((await scanAccessibility(page)).violations).toEqual([])
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByText('Lifecycle 00', { exact: true }).last()).toBeVisible()
  expect((await scanAccessibility(page)).violations).toEqual([])
  const reviewLocale = SERVED_LOCALES.at(-1)!
  const reviewMessages = messagesForLocale(reviewLocale)
  await page.goto(consolePath(`/api-keys?id=${keys[0]!.id}`, reviewLocale))
  await expect(
    page.getByRole('heading', { name: reviewMessages.console.apiKeys.title, exact: true })
  ).toBeVisible()
  await expect(
    page.getByText(reviewMessages.console.apiKeys.revoked, { exact: true }).last()
  ).toBeVisible()
  setSystemRole(email, 'USER')
  await page.reload()
  await expect(
    page.getByRole('heading', { name: reviewMessages.console.apiKeys.title, exact: true })
  ).toHaveCount(0)
})
