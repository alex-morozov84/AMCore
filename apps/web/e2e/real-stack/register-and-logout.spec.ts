import { DEFAULT_LOCALE, SERVED_LOCALES } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { isProductHome, messagesForLocale, productPath } from '../shared/product-settings'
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
for (const locale of publicSignup ? SERVED_LOCALES : [DEFAULT_LOCALE]) {
  const other = SERVED_LOCALES.find((value) => value !== locale)
  // Keep the original Playwright case ID for the default language.
  test.describe(locale === DEFAULT_LOCALE ? '' : locale, () => {
    const browserLocale = publicSignup ? (other ?? 'de-DE') : DEFAULT_LOCALE
    test.use({ locale: browserLocale })
    test(title, details, async ({ page }) => {
      const messages = messagesForLocale(locale)
      const email = uniqueEmail('register-logout')
      if (publicSignup) {
        const registration = page.waitForResponse(
          (response) =>
            response.url().endsWith('/api/auth/register') &&
            response.request().method() === 'POST' &&
            response.status() === 201
        )
        await registerViaUi(page, email, { pageLocale: locale })
        const response = await registration
        const language = await response.request().headerValue('accept-language')
        expect(language?.split(',')[0]).toBe(browserLocale)
        expect(response.request().postDataJSON().locale).toBe(locale)
        expect((await response.json()).user.locale).toBe(locale)
        const profile = await page.request.get('/api/auth/me')
        expect(profile.status()).toBe(200)
        expect((await profile.json()).user.locale).toBe(locale)
      } else await signInPreparedAccount(page, email, { emailVerified: true })

      await expect(page).toHaveURL((url) => isProductHome(url, locale))
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.dashboard.welcome)

      const protectedUrl = new URL(page.url())
      const loginUrl = new URL(productPath('/login', locale), protectedUrl.origin)
      await signOutViaUi(page, locale)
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
      await loginViaUi(page, email, { pageLocale: publicSignup ? other : DEFAULT_LOCALE })
      await expect(page).toHaveURL((url) => isProductHome(url, locale))
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.dashboard.welcome)
    })
  })
}
