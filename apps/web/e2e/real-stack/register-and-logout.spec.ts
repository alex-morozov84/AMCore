import { expect, test } from '@playwright/test'

import { isProductHome, messages, productPath } from '../shared/product-settings'
import { expectProtectedRedirect } from '../shared/protected-navigation'

import { loginViaUi, registerViaUi, signOutViaUi, uniqueEmail } from './helpers'

/**
 * Real registration and second login traverse the BFF, API and Redis session vault.
 *
 * Deliberately registers with no `name` — `registerSchema`'s `name` is
 * optional, and this is the end-to-end proof that omitting it really works
 * (the dashboard's generic "Welcome!" instead of "Welcome, {name}!" is the
 * observable signal that no name reached the backend).
 */
test('register creates an account, lands on the dashboard, logs out and authenticates the same account again', async ({
  page,
}) => {
  const email = uniqueEmail('register-logout')
  await registerViaUi(page, email)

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
