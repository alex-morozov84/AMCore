import { expect, type Page, test } from '@playwright/test'

import { logoutViaApi, registerViaUi, uniqueEmail } from '../real-stack/helpers'
import { isProductHome, messages, productPath } from '../shared/product-settings'
import { activeTarget, guardedSql } from '../support/managed-target.mjs'

import { appleBrowserFixture } from './apple-browser-fixture'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

async function terminal(page: Page, match: (url: URL) => boolean) {
  try {
    await page.waitForURL(match, { timeout: 15000 })
  } catch {
    throw new Error('OAuth surface did not reach its controlled terminal destination')
  }
}

async function startSiteApple(page: Page, product: string) {
  await page.goto(`${product}${productPath('/login')}`)
  // The site UI exposes Google. Start Apple's transport from a same-origin document.
  await page.evaluate(() => window.location.assign('/api/auth/oauth/apple'))
}

function accountCounts(email: string) {
  return guardedSql(
    `SELECT (SELECT count(*) FROM core.users WHERE "emailCanonical"=:'email'),
      (SELECT count(*) FROM core.oauth_accounts a JOIN core.users u ON u.id=a."userId" WHERE u."emailCanonical"=:'email'),
      (SELECT count(*) FROM core.sessions s JOIN core.users u ON u.id=s."userId" WHERE u."emailCanonical"=:'email');`,
    { email }
  ).trim()
}

async function ageProductAnchor(page: Page, product: string) {
  const context = page.context()
  const originalEmail = uniqueEmail('apple-old-binding')
  await registerViaUi(page, originalEmail)
  const previousAnchor = (await context.cookies(product)).find(
    (cookie) => cookie.name === 'amcore_browser_context'
  )
  expect(Boolean(previousAnchor)).toBe(true)
  expect(
    guardedSql(
      `UPDATE core.browser_auth_contexts AS context
       SET "createdAt" = clock_timestamp() - interval '13 days'
       FROM core.auth_session_families AS family
       JOIN core.users AS actor ON actor.id = family."userId"
       WHERE family.id = context."currentFamilyId" AND actor."emailCanonical" = :'email';`,
      { email: originalEmail }
    ).trim()
  ).toBe('UPDATE 1')
  await logoutViaApi(context.request, product)
  await context.clearCookies({ name: 'amcore_session' })
  await context.clearCookies({ name: 'amcore_auth_pending' })
  expect(
    (await context.cookies(product)).some(
      (cookie) => cookie.name === 'amcore_browser_context' && cookie.value === previousAnchor?.value
    )
  ).toBe(true)
  return previousAnchor?.value
}

test('site Apple completion creates one verified identity and preserves first form_post name', async ({
  browser,
}) => {
  const { product } = activeTarget().origins
  const context = await browser.newContext({
    baseURL: product,
    ignoreHTTPSErrors: true,
    serviceWorkers: 'block',
  })
  const email = uniqueEmail('apple-first-profile')
  try {
    const page = await context.newPage()
    const previousAnchor = await ageProductAnchor(page, product)
    const seen = await appleBrowserFixture(context, product, email, true, { surface: 'site' })
    await startSiteApple(page, product)
    await terminal(page, (url) => url.origin === product && isProductHome(url))
    expect(seen()).toBe(true)
    const response = await context.request.get(`${product}/api/auth/me`)
    expect(response.status()).toBe(200)
    const { user } = await response.json()
    expect({ email: user.email, name: user.name, verified: user.emailVerified }).toEqual({
      email,
      name: 'Fixture Member',
      verified: true,
    })
    const cookies = await context.cookies(product)
    const anchor = cookies.find((cookie) => cookie.name === 'amcore_browser_context')
    const sid = cookies.find((cookie) => cookie.name === 'amcore_session')
    expect(Boolean(anchor && anchor.value === previousAnchor)).toBe(true)
    const sidLifetime = (sid?.expires ?? 0) - Date.now() / 1000
    expect(sidLifetime).toBeGreaterThan(180 * 86400 - 120)
    expect(sidLifetime).toBeLessThanOrEqual(180 * 86400)
    expect(accountCounts(email)).toBe('1|1|1')
    expect((await context.cookies(product)).some((cookie) => cookie.name === 'refresh_token')).toBe(
      false
    )
  } finally {
    await context.close().catch(() => undefined)
  }
})

for (const scenario of [
  'signature',
  'issuer',
  'audience',
  'expired',
  'missing',
  'subject',
  'missing-email',
  'email-type',
  'verified-type',
  'unverified',
]) {
  test(`site Apple rejects ${scenario} before account or session creation`, async ({ browser }) => {
    const { product } = activeTarget().origins
    const context = await browser.newContext({
      baseURL: product,
      ignoreHTTPSErrors: true,
      serviceWorkers: 'block',
    })
    const email = uniqueEmail(`apple-reject-${scenario}`)
    try {
      const page = await context.newPage()
      if (scenario === 'unverified') {
        await registerViaUi(page, email)
        expect((await logoutViaApi(context.request, product)).status()).toBe(200)
      }
      const before = accountCounts(email)
      const seen = await appleBrowserFixture(context, product, email, true, {
        surface: 'site',
        scenario,
      })
      const rejected = page.waitForResponse(
        (response) => {
          const url = new URL(response.url())
          return (
            url.origin === product &&
            url.pathname === '/api/auth/oauth/apple/callback' &&
            response.status() === 303
          )
        },
        { timeout: 15000 }
      )
      await startSiteApple(page, product)
      const response = await rejected
      expect(response.headers()['referrer-policy']).toBe('no-referrer')
      await terminal(
        page,
        (url) =>
          url.origin === product &&
          url.pathname === productPath('/login') &&
          url.searchParams.has('oauthError')
      )
      await expect(
        page.getByRole('button', { name: messages.auth.login, exact: true })
      ).toBeVisible()
      expect(seen()).toBe(true)
      expect((await context.request.get(`${product}/api/auth/me`)).status()).toBe(401)
      expect(accountCounts(email)).toBe(before)
    } finally {
      await context.close().catch(() => undefined)
    }
  })
}

test('ordinary staff Apple login cannot register a new account', async ({ browser }) => {
  const { staff } = activeTarget().origins
  if (!staff) throw new Error('Staff OAuth fixture required')
  const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' })
  const email = uniqueEmail('apple-staff-new')
  try {
    const page = await context.newPage()
    const seen = await appleBrowserFixture(context, staff, email)
    await page.goto(`${staff}${productPath('/login')}`)
    await page.getByRole('link', { name: messages.auth.continueWithApple, exact: true }).click()
    await terminal(
      page,
      (url) =>
        url.origin === staff &&
        url.pathname === productPath('/login') &&
        url.searchParams.has('oauthError')
    )
    expect(seen()).toBe(true)
    expect((await context.request.get(`${staff}/api/auth/me`)).status()).toBe(401)
    expect(accountCounts(email)).toBe('0|0|0')
  } finally {
    await context.close().catch(() => undefined)
  }
})
