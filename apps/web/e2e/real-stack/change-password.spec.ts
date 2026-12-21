import { randomUUID } from 'node:crypto'

import { expect, type Page, test } from '@playwright/test'

import { expectNoAxeViolations } from '../shared/axe'
import { isProductHome, messages } from '../shared/product-settings'
import { preparePasswordAccount } from '../support/password-account'

import { loginViaUi, TEST_PASSWORD } from './helpers'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

async function openPasswordForm(page: Page) {
  await page.getByRole('button', { name: new RegExp(messages.account.menuLabel) }).click()
  await page.getByRole('menuitem', { name: messages.account.profile }).click()
  const profile = page.getByRole('dialog', { name: messages.account.profileTitle })
  await profile.getByRole('button', { name: messages.account.changePassword }).click()
  return profile
}

test('changing a password signs out both browsers and requires the new password', async ({
  page,
  browser,
  baseURL,
}) => {
  const email = `password-change-${randomUUID()}@e2e.amcore.test`
  const newPassword = 'FixtureNewPassword456'
  await preparePasswordAccount(email, TEST_PASSWORD)
  const other = await browser.newContext({ baseURL })
  try {
    const second = await other.newPage()
    await loginViaUi(page, email)
    await loginViaUi(second, email)
    await page.waitForURL(isProductHome)
    await second.waitForURL(isProductHome)
    expect((await second.request.get('/api/auth/me')).status()).toBe(200)

    const profile = await openPasswordForm(page)
    await expect(profile.getByText(messages.account.passwordChangeSignOut)).toBeVisible()
    await expectNoAxeViolations(page)
    await profile
      .getByLabel(messages.account.currentPassword, { exact: true })
      .fill('WrongFixturePassword123')
    await profile.getByLabel(messages.auth.newPassword, { exact: true }).fill(newPassword)
    await profile.getByRole('button', { name: messages.account.changePassword }).click()
    await expect(profile.getByText(messages.account.invalidCurrentPassword)).toBeVisible()

    await profile.getByLabel(messages.account.currentPassword, { exact: true }).fill(TEST_PASSWORD)
    await profile.getByRole('button', { name: messages.account.changePassword }).click()
    await expect(page.getByText(messages.auth.passwordChangedSignIn)).toBeVisible()
    expect((await page.request.get('/api/auth/me')).status()).toBe(401)
    expect((await second.request.get('/api/auth/me')).status()).toBe(401)

    await page.getByRole('textbox', { name: messages.auth.email, exact: true }).fill(email)
    const password = page.getByLabel(messages.auth.password, { exact: true })
    const login = page.getByRole('button', { name: messages.auth.login, exact: true })
    await password.fill(TEST_PASSWORD)
    const rejected = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/auth/login' && response.status() === 401
    )
    await login.click()
    await rejected
    await password.fill(newPassword)
    await login.click()
    await page.waitForURL(isProductHome)
  } finally {
    await other.close()
  }
})

for (const commit of [false, true]) {
  test(`an interrupted password change is not replayed (committed: ${commit})`, async ({
    page,
  }) => {
    const email = `password-unknown-${randomUUID()}@e2e.amcore.test`
    await preparePasswordAccount(email, TEST_PASSWORD)
    await loginViaUi(page, email)
    await page.waitForURL(isProductHome)
    let calls = 0
    await page.route('**/api/auth/change-password', async (route) => {
      calls++
      if (commit) {
        expect((await route.fetch()).status()).toBe(204)
      }
      await route.abort()
    })
    const profile = await openPasswordForm(page)
    const change = profile.getByRole('button', { name: messages.account.changePassword })
    await profile.getByLabel(messages.account.currentPassword, { exact: true }).fill(TEST_PASSWORD)
    await profile
      .getByLabel(messages.auth.newPassword, { exact: true })
      .fill('FixtureNewPassword456')
    await change.click()
    await expect(profile.getByText(messages.account.passwordChangeUnknown)).toBeVisible()
    await expect(change).toBeDisabled()
    await profile.getByRole('link', { name: messages.auth.login }).click()
    await page.waitForURL((url) => url.pathname.endsWith('/sign-in-again'))
    expect(calls).toBe(1)
    await page.getByRole('textbox', { name: messages.auth.email, exact: true }).fill(email)
    await page
      .getByLabel(messages.auth.password, { exact: true })
      .fill(commit ? 'FixtureNewPassword456' : TEST_PASSWORD)
    const submit = page.getByRole('button', { name: messages.auth.login, exact: true })
    await submit.click()
    if (!commit) {
      await expect(
        page.getByRole('link', { name: messages.auth.activeSessionContinue, exact: true })
      ).toBeVisible()
      const current = await page.request.get('/api/auth/me')
      expect(current.status()).toBe(200)
      expect((await current.json()).user.email).toBe(email)
      await page
        .getByRole('button', { name: messages.auth.activeSessionSignOut, exact: true })
        .click()
      await expect(
        page.getByText(messages.auth.activeSessionSignedOut, { exact: true })
      ).toBeVisible()
      await submit.click()
    }
    await page.waitForURL(isProductHome)
    expect(calls).toBe(1)
  })
}

test('a late password-change reply leaves the replacement login active', async ({
  context,
  page,
}) => {
  const email = `password-late-${randomUUID()}@e2e.amcore.test`
  const replacement = `replacement-${randomUUID()}@e2e.amcore.test`
  await preparePasswordAccount(email, TEST_PASSWORD)
  await preparePasswordAccount(replacement, TEST_PASSWORD)
  await loginViaUi(page, email)
  await page.waitForURL(isProductHome)
  const committed = Promise.withResolvers<number>()
  const release = Promise.withResolvers<void>()
  const delivered = Promise.withResolvers<void>()
  await page.route('**/api/auth/change-password', async (route) => {
    try {
      const response = await route.fetch()
      committed.resolve(response.status())
      await release.promise
      await route.fulfill({ response })
      delivered.resolve()
    } catch (error) {
      committed.reject(error)
      delivered.reject(error)
    }
  })
  const profile = await openPasswordForm(page)
  await profile.getByLabel(messages.account.currentPassword, { exact: true }).fill(TEST_PASSWORD)
  await profile.getByLabel(messages.auth.newPassword, { exact: true }).fill('FixtureNewPassword456')
  await profile.getByRole('button', { name: messages.account.changePassword }).click()
  try {
    expect(await committed.promise).toBe(204)
    const second = await context.newPage()
    await loginViaUi(second, replacement)
    await second.waitForURL(isProductHome)
    release.resolve()
    await delivered.promise
    const admitted = await second.request.get('/api/auth/me')
    expect(admitted.status()).toBe(200)
    expect((await admitted.json()).user.email).toBe(replacement)
  } finally {
    release.resolve()
  }
})
