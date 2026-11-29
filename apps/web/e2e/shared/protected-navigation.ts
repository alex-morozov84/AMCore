import { expect, type Locator, type Page } from '@playwright/test'

export async function expectProtectedRedirect(
  page: Page,
  protectedUrl: URL,
  loginUrl: URL,
  loginForm: Locator,
  protectedContent: Locator
) {
  const response = await page.goto(protectedUrl.href)
  await expect(page).toHaveURL(
    (url) => url.origin === loginUrl.origin && url.pathname === loginUrl.pathname
  )
  if (!response) throw new Error('Expected a document response after the protected redirect')
  expect(response.status()).toBe(200)
  const destination = new URL(response.url())
  expect(destination.origin).toBe(loginUrl.origin)
  expect(destination.pathname).toBe(loginUrl.pathname)
  await expect(loginForm).toBeVisible()
  await expect(protectedContent).toHaveCount(0)
}
