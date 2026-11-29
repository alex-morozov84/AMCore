import { expect, test } from '@playwright/test'

import { waitForAnimationsToFinish } from '../shared/axe'
import { expectDocumentCsp, observeCspViolations } from '../shared/enforcing-csp'
import { isProductHome, messages, productPath } from '../shared/product-settings'
import { activeTarget } from '../support/managed-target.mjs'
import { preparePasswordAccount } from '../support/password-account'

import { loginViaUi, TEST_PASSWORD, uniqueEmail } from './helpers'

/** Check enforcing CSP against the production standalone server, including real navigation. */
test('production build: no CSP violations during normal navigation', async ({ page }) => {
  const violations = await observeCspViolations(page)

  const path = productPath('/login')
  await expectDocumentCsp(await page.goto(path), new URL(path, activeTarget().origins.product))
  const email = page.getByRole('textbox', { name: messages.auth.email, exact: true })
  await expect(email).toBeVisible()
  await email.fill('not-an-email')
  await page.getByRole('button', { name: messages.auth.login, exact: true }).click()
  await expect(email).toHaveAttribute('aria-invalid', 'true')

  expect(violations, `unexpected CSP violations: ${violations.join(', ')}`).toHaveLength(0)
})

test('production build: every inline <script> the server returns carries the CSP nonce', async ({
  page,
}) => {
  const path = productPath('/login')
  await expectDocumentCsp(await page.goto(path), new URL(path, activeTarget().origins.product))
})

test('production build: theme still applies before paint under the real CSP, no flash', async ({
  page,
}) => {
  await page.addInitScript(() => window.localStorage.setItem('amcore-theme', 'dark'))

  await page.goto(productPath('/login'))

  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  expect(isDark).toBe(true)
})

test('production build: the authenticated dashboard (sidebar style= attributes included) produces no CSP violations', async ({
  page,
}) => {
  // The authenticated shell exercises sidebar markup absent from the public login page.
  const violations = await observeCspViolations(page)

  const email = uniqueEmail('csp-dashboard')
  await preparePasswordAccount(email, TEST_PASSWORD, { name: 'E2E Test' })
  await loginViaUi(page, email)
  const path = productPath().replace(/\/$/, '') || '/'
  await expectDocumentCsp(await page.goto(path), new URL(path, activeTarget().origins.product))
  await expect(page).toHaveURL(isProductHome)

  // Also exercises the mobile Sheet variant (a second, structurally
  // different sidebar render) while we have a real authenticated session.
  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByRole('button', { name: messages.nav.toggleSidebar, exact: true }).click()
  await expect(page.locator('[data-slot="sidebar"][data-mobile="true"]')).toBeVisible()
  await waitForAnimationsToFinish(page, '[data-slot="sidebar"][data-mobile="true"]')

  expect(
    violations,
    `unexpected CSP violations on the dashboard: ${violations.join(', ')}`
  ).toHaveLength(0)
})
