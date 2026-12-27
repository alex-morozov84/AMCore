import { DEFAULT_LOCALE, SERVED_LOCALES } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { isProductHome, messages, productPath } from '../shared/product-settings'
import { expectProtectedRedirect } from '../shared/protected-navigation'
import { publicSignup } from '../support/product-expectations'

import {
  loginViaUi,
  registerViaUi,
  signInPreparedAccount,
  signOutViaUi,
  uniqueEmail,
} from './helpers'

/**
 * Real registration and second login traverse the BFF, API and Redis session vault.
 *
 * Deliberately registers with no `name` — `registerSchema`'s `name` is
 * optional, and this is the end-to-end proof that omitting it really works
 * (the dashboard's generic "Welcome!" instead of "Welcome, {name}!" is the
 * observable signal that no name reached the backend).
 */
const title = publicSignup
  ? 'register creates an account, lands on the dashboard, logs out and authenticates the same account again'
  : 'existing account signs in, loses protected access after logout and signs in again'
const details = publicSignup
  ? {}
  : { annotation: { type: 'case-id', description: 'existing-account-logout' } }
test(title, details, async ({ page }) => {
  const email = uniqueEmail('register-logout')
  if (publicSignup) {
    const second = SERVED_LOCALES.find((locale) => locale !== DEFAULT_LOCALE)
    const registration = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/auth/register') &&
        response.request().method() === 'POST' &&
        response.status() === 201
    )
    await registerViaUi(page, email, { pageLocale: second })
    expect((await (await registration).json()).user.locale).toBe(DEFAULT_LOCALE)
  } else await signInPreparedAccount(page, email, { emailVerified: true })

  await expect(page).toHaveURL(isProductHome)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.dashboard.welcome)

  const protectedUrl = new URL(page.url())
  const loginUrl = new URL(productPath('/login'), protectedUrl.origin)
  await signOutViaUi(page)
  await expect(page).toHaveURL(
    (url) => url.origin === loginUrl.origin && url.pathname === loginUrl.pathname
  )

  await expectProtectedRedirect(
    page,
    protectedUrl,
    loginUrl,
    page.getByRole('button', { name: messages.auth.login, exact: true }),
    page.getByRole('heading', { name: messages.dashboard.welcome, exact: true })
  )
  await loginViaUi(page, email)
  await expect(page).toHaveURL(isProductHome)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.dashboard.welcome)
})
