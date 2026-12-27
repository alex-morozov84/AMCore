import { DEFAULT_LOCALE, localizedFrontendUrl } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { messages } from '../shared/product-settings'
import { activeTarget, guardedExec, guardedSql } from '../support/managed-target.mjs'

import { signInPreparedAccount, TEST_PASSWORD, uniqueEmail } from './helpers'
import { inviteRecipient, membershipCount } from './invitation-recipient.helpers'

test('recipient known429 synchronizes without replaying credentials', async ({ page }) => {
  const target = activeTarget()
  const email = uniqueEmail('known-rejection')
  const { token } = await inviteRecipient(email)
  await page.goto(
    localizedFrontendUrl(target.origins.product, DEFAULT_LOCALE, `invite/accept?token=${token}`)
  )
  const panel = page.getByRole('tabpanel', { name: messages.auth.login, exact: true })
  await panel.getByLabel(messages.auth.password, { exact: true }).fill(TEST_PASSWORD)
  let submissions = 0
  await page.route('**/api/invitation-flows/*/login', async (route) => {
    submissions++
    await route.fulfill({
      status: 429,
      contentType: 'application/json',
      headers: { 'retry-after': '1' },
      body: JSON.stringify({ errorCode: 'RATE_LIMIT_EXCEEDED', statusCode: 429 }),
    })
  })
  const synchronization = page.waitForResponse((r) =>
    new URL(r.url()).pathname.endsWith('/context')
  )
  await panel.getByRole('button', { name: messages.auth.login, exact: true }).click()
  expect((await synchronization).status()).toBe(200)
  await expect(panel.getByRole('button', { name: messages.auth.login, exact: true })).toBeEnabled()
  await expect(
    page.getByRole('heading', { name: messages.invitationRecipient.signInTitle, exact: true })
  ).toBeVisible()
  expect(submissions).toBe(1)
})

test('opens the original invitation after server revocation while its old session is still in Redis', async ({
  page,
}) => {
  const product = activeTarget().origins.product
  const email = uniqueEmail('invited-after-revocation')
  const { token, org } = await inviteRecipient(email)
  const link = localizedFrontendUrl(product, DEFAULT_LOCALE, `invite/accept?token=${token}`)
  await signInPreparedAccount(page, email, { emailVerified: true })
  await page.goto(link)
  const t = messages.invitationRecipient
  const consent = page.getByRole('heading', {
    name: t.consentTitle.replace('{organization}', org.name),
    exact: true,
  })
  const accept = page.getByRole('button', { name: t.accept, exact: true })
  await expect(consent).toBeVisible()
  await expect(accept).toBeEnabled()
  expect(membershipCount(email, org.id)).toBe('0')
  const sid = (await page.context().cookies()).find(({ name }) => name === 'amcore_session')
  expect(Boolean(sid)).toBe(true)
  expect(
    guardedSql(
      `UPDATE core.auth_session_families AS family
       SET "revokedAt" = clock_timestamp()
       FROM core.users AS actor
       WHERE family."userId" = actor.id AND actor."emailCanonical" = :'email'
         AND family."publicationState" = 'published';`,
      { email }
    ).trim()
  ).toBe('UPDATE 1')
  expect(guardedExec('redis', 'redis-cli', 'EXISTS', `web:session:v1:${sid!.value}`).trim()).toBe(
    '1'
  )
  await page.goto(link)
  const panel = page.getByRole('tabpanel', { name: messages.auth.login, exact: true })
  await expect(panel).toBeVisible()
  await expect(consent).toHaveCount(0)
  await expect(accept).toHaveCount(0)
  expect(membershipCount(email, org.id)).toBe('0')
  expect(new URL(page.url()).pathname).toContain('/invite/flow/')
  await panel.getByLabel(messages.auth.password, { exact: true }).fill(TEST_PASSWORD)
  const login = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/login') && response.request().method() === 'POST'
  )
  await panel.getByRole('button', { name: messages.auth.login, exact: true }).click()
  expect((await login).status()).toBe(200)
  const profile = await page.request.get('/api/auth/me')
  expect(profile.status()).toBe(200)
  expect((await profile.json()).user.email).toBe(email)
})
