import { type Page, test } from '@playwright/test'

import { messages, productPath } from '../shared/product-settings'
import { expectProtectedRedirect } from '../shared/protected-navigation'
import { activeTarget } from '../support/managed-target.mjs'

/**
 * `requireSession()` (`shared/api/bff/dal.ts`) is the real auth gate — not
 * `(dashboard)/layout.tsx`, which doesn't re-render on client-side
 * navigation between sibling protected routes. Each protected page must
 * gate independently; this exercises two of them against a real,
 * cookie-free session (no BFF vault entry to find), not a mock.
 */
test('an unauthenticated visitor is redirected to login from the dashboard root', async ({
  page,
}) => {
  await expectGuestRedirect(page, '/', messages.dashboard.welcome)
})

test('an unauthenticated visitor is redirected to login from the sessions page', async ({
  page,
}) => {
  await expectGuestRedirect(page, '/settings/sessions', messages.sessions.title)
})

async function expectGuestRedirect(page: Page, path: string, heading: string) {
  const origin = activeTarget().origins.product
  await expectProtectedRedirect(
    page,
    new URL(productPath(path), origin),
    new URL(productPath('/login'), origin),
    page.getByRole('button', { name: messages.auth.login, exact: true }),
    page.getByRole('heading', { name: heading, exact: true })
  )
}
