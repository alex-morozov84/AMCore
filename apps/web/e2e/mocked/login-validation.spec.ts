import { type CatalogueLocale, DEFAULT_LOCALE, SERVED_LOCALES } from '@amcore/shared'
import { expect, type Page } from '@playwright/test'

import { test } from '../shared/auth-test'
import { expectNoAxeViolations } from '../shared/axe'
import { messages as authCopy, messagesForLocale, productPath } from '../shared/product-settings'

const alternate = SERVED_LOCALES.find((locale) => locale !== DEFAULT_LOCALE)

async function expectPasswordHint(page: Page, locale: CatalogueLocale) {
  const input = page.locator('input[type="password"]')
  const hint = page.getByText(messagesForLocale(locale).auth.passwordRequirements, { exact: true })
  await expect(hint).toBeVisible()
  const hintId = await hint.getAttribute('id')
  if (!hintId) throw new Error('Password hint has no ID')
  await expect(input).toHaveAttribute('aria-describedby', hintId)
  return input
}

async function expectHintAndErrorDescription(page: Page) {
  const input = page.locator('input[type="password"]')
  const hint = page.locator('[data-slot="form-description"]')
  const error = page.locator('[data-slot="form-message"]')
  await expect(error).toBeVisible()
  const hintId = await hint.getAttribute('id')
  const errorId = await error.getAttribute('id')
  if (!hintId || !errorId) throw new Error('Password description or error has no ID')
  await expect(input).toHaveAttribute('aria-describedby', `${hintId} ${errorId}`)
}

/**
 * Client-side Zod validation (`useLocalizedForm()`) must reject an obviously
 * invalid submission before any request reaches the BFF — asserted
 * structurally (`aria-invalid`, no network call), not against the exact
 * translated copy, so this spec doesn't need updating every time a message
 * changes wording or a locale is added.
 */

test('login form rejects an invalid submission without calling the BFF', async ({ page }) => {
  let loginRequestSeen = false
  await page.route('**/api/auth/login', (route) => {
    loginRequestSeen = true
    return route.abort()
  })

  await page.goto(productPath('/login'))
  // A real visibility interaction establishes hydration before submitting invalid data.
  await page.getByRole('button', { name: authCopy.common.showPassword, exact: true }).click()
  await expect(page.locator('input[name="password"]')).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: authCopy.common.hidePassword, exact: true }).click()
  await expect(page.locator('input[name="password"]')).toHaveAttribute('type', 'password')

  await page.getByRole('textbox', { name: authCopy.auth.email, exact: true }).fill('not-an-email')
  // Password left empty — required field.
  await page.getByRole('button', { name: authCopy.auth.login, exact: true }).click()

  await expect(
    page.getByRole('textbox', { name: authCopy.auth.email, exact: true })
  ).toHaveAttribute('aria-invalid', 'true')
  expect(loginRequestSeen).toBe(false)
})

test('register form rejects a weak password without calling the BFF', async ({ page }) => {
  let registerRequestSeen = false
  await page.route('**/api/auth/register', (route) => {
    registerRequestSeen = true
    return route.abort()
  })

  await page.goto(productPath('/register'))

  await page.getByRole('button', { name: authCopy.common.showPassword, exact: true }).click()
  await expect(page.locator('input[name="password"]')).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: authCopy.common.hidePassword, exact: true }).click()

  const input = await expectPasswordHint(page, DEFAULT_LOCALE)

  await page
    .getByRole('textbox', { name: authCopy.auth.email, exact: true })
    .fill('spike-e2e@example.com')
  // `registerSchema` requires min 8 chars + an uppercase + a digit.
  await input.fill('weak')
  await page.getByRole('button', { name: authCopy.auth.register, exact: true }).click()

  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expectHintAndErrorDescription(page)
  expect(registerRequestSeen).toBe(false)
})

if (alternate) {
  test(
    'registration password hint uses the alternate language configured for the fork',
    {
      annotation: { type: 'case-id', description: 'registration-password-hint' },
    },
    async ({ page }) => {
      await page.goto(productPath('/register', alternate))
      await expectPasswordHint(page, alternate)
    }
  )
}

test('reset form explains the password rule and rejects a weak password locally', async ({
  page,
}) => {
  let resetRequestSeen = false
  await page.route('**/api/auth/reset-password', (route) => {
    resetRequestSeen = true
    return route.abort()
  })

  await page.goto(productPath(`/reset-password?token=${'a'.repeat(64)}`))
  const input = await expectPasswordHint(page, DEFAULT_LOCALE)
  await input.fill('weak')
  await page.getByRole('button', { name: authCopy.auth.resetPasswordSubmit, exact: true }).click()

  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expectHintAndErrorDescription(page)
  expect(resetRequestSeen).toBe(false)
})

if (alternate) {
  test(
    'reset password hint uses the alternate language configured for the fork and is absent without a token',
    {
      annotation: { type: 'case-id', description: 'reset-password-hint' },
    },
    async ({ page }) => {
      await page.goto(productPath(`/reset-password?token=${'a'.repeat(64)}`, alternate))
      await expectPasswordHint(page, alternate)

      await page.goto(productPath('/reset-password', alternate))
      await expect(page.locator('input[type="password"]')).toHaveCount(0)
      await expect(
        page.getByText(messagesForLocale(alternate).auth.passwordRequirements, { exact: true })
      ).toHaveCount(0)
    }
  )
}

test('valid reset submission reaches the BFF and replaces the form on success', async ({
  page,
}) => {
  let resetRequestSeen = false
  await page.route('**/api/auth/reset-password', (route) => {
    resetRequestSeen = true
    return route.fulfill({ status: 204, body: '' })
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(productPath(`/reset-password?token=${'a'.repeat(64)}`))
  const oldHeading = await page.getByRole('heading', { level: 1 }).innerText()
  const oldSubtitle = await page.locator('[data-slot="card-description"]').innerText()
  const input = await expectPasswordHint(page, DEFAULT_LOCALE)
  await input.fill('CorrectPassword1')
  await page.getByRole('button', { name: authCopy.auth.resetPasswordSubmit, exact: true }).click()

  await expect(page.getByText(authCopy.auth.resetPasswordSuccess, { exact: true })).toBeVisible()
  await expect(page.getByText(authCopy.auth.passwordRequirements, { exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    authCopy.auth.resetPasswordSuccessTitle
  )
  await expect(page.getByRole('heading', { name: oldHeading, exact: true })).toHaveCount(0)
  await expect(page.getByText(oldSubtitle, { exact: true })).toHaveCount(0)
  await expect(page.locator('input[type="password"]')).toHaveCount(0)
  await expect(page.getByRole('link', { name: authCopy.auth.login, exact: true })).toHaveAttribute(
    'href',
    /\/login$/
  )
  await expectNoAxeViolations(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  )
  expect(resetRequestSeen).toBe(true)
})

// These page branches need actual Next route/query/link wiring but no live backend.
const authPath = (route: string) => productPath(`/${route}`)

test('login page links to forgot-password', async ({ page }) => {
  await page.goto(authPath('login'))
  await page.getByRole('link', { name: authCopy.auth.forgotPassword }).click()
  await expect(page).toHaveURL(new RegExp(`${authPath('forgot-password')}$`))
})

for (const route of ['reset-password', 'verify-email'] as const) {
  test(`${route} with no token shows the invalid-link state`, async ({ page }) => {
    let mutations = 0
    page.on('request', (request) => {
      if (
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()) &&
        /\/api\/auth\/(reset-password|verify-email)$/.test(new URL(request.url()).pathname)
      )
        mutations++
    })
    await page.goto(authPath(route))
    const linkTarget = route === 'reset-password' ? 'forgot-password' : 'resend-verification'
    const link = page.locator(`a[href="${authPath(linkTarget)}"]`)
    await expect(page.getByText(authCopy.errors.TOKEN_INVALID, { exact: true })).toBeVisible()
    await expect(page.locator('input[name="password"]')).toHaveCount(0)
    await expect(link).toBeVisible()
    await link.click()
    await expect(page).toHaveURL(new RegExp(`${authPath(linkTarget)}$`))
    expect(mutations).toBe(0)
  })
}
