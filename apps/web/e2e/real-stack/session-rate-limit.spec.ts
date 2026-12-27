import { createHash } from 'node:crypto'
import { isIP } from 'node:net'

import { PRODUCT_ADMIN_CONFIG, productAdminPath, SERVED_LOCALES } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { expectNoAxeViolations } from '../shared/axe'
import { messages, productPath } from '../shared/product-settings'
import { activeTarget, guardedExec, guardedSql } from '../support/managed-target.mjs'

import {
  ensureAdministrationSession,
  logoutViaApi,
  productAdministrationOrigin,
  signInPreparedAccount,
  uniqueEmail,
} from './helpers'

const user = 'Session Recovery'
const mePath = '**/api/auth/me'

/** Only the test's disposable Redis is reachable through guardedExec. */
function probeBudget(email: string) {
  const ip = guardedSql(
    `SELECT DISTINCT s."ipAddress" FROM core.sessions s
      JOIN core.users u ON u.id = s."userId"
      WHERE u."emailCanonical" = :'email' AND s."revokedAt" IS NULL;`,
    { email }
  ).trim()
  if (!isIP(ip)) throw new Error('Expected one source address for the scenario session')
  const digest = createHash('sha256')
    .update('BrowserPublicationsController-probe-' + ip)
    .digest('hex')
  const key = 'ratelimit:v1:' + digest
  const redis = (...args: string[]) => guardedExec('redis', 'redis-cli', ...args).trim()
  return {
    release: () => redis('DEL', key),
    read: () => Number(redis('GET', key)),
    start: (ms: number) =>
      Number(
        redis(
          'EVAL',
          `local t=redis.call('TIME')
local stamp=t[1]*1000+math.floor(t[2]/1000)+tonumber(ARGV[1])
redis.call('SET',KEYS[1],stamp,'PX',ARGV[1])
return stamp`,
          '1',
          key,
          String(ms)
        )
      ),
  }
}

test('rechecks server admission before displaying the dashboard', async ({ page }) => {
  const email = uniqueEmail('session-retry')
  await signInPreparedAccount(page, email, { name: user })
  const menu = page.getByLabel(messages.account.menuLabel)
  await expect(menu).toBeVisible()
  await ensureAdministrationSession(page.context(), email)
  const budget = probeBudget(email)
  const reads: string[] = []
  await page.route(mePath, async (route) => {
    reads.push(new URL(route.request().url()).origin)
    await route.continue()
  })
  // Hold the independent preference read so it cannot hide a missing admission probe.
  const timePath = '**/api/time-mode'
  let timeReads = 0
  let release = Promise.withResolvers<void>()
  await page.route(timePath, async (route) => {
    timeReads++
    await release.promise
    await route.continue()
  })
  let stamp = budget.start(20_000)
  for (let i = 0; i < 4; i++) {
    release = Promise.withResolvers<void>()
    const timeRequest = page.waitForRequest(timePath)
    const timeResponse = page.waitForResponse(timePath)
    await (i === 0 ? page.goto(productPath()) : page.reload())
    await expect(menu).toBeVisible()
    expect((await timeRequest).method()).toBe('GET')
    const admitted = budget.read()
    expect(admitted - stamp).toBe(1200)
    release.resolve()
    expect((await timeResponse).status()).toBe(200)
    stamp = budget.read()
    expect(stamp - admitted).toBe(600)
  }
  await page.unroute(timePath)
  expect(timeReads).toBe(4)
  const site = activeTarget().origins.product
  expect(reads).toEqual([site, site, site, site])

  const dashboard = page.getByRole('heading', { name: new RegExp(user) })
  const waiting = page.getByRole('status').filter({ hasText: /\d/ })
  const destinations = [
    new URL(productPath(), site),
    new URL(productPath(productAdminPath()), productAdministrationOrigin()),
  ]
  for (const [index, path] of destinations.entries()) {
    await test.step(`recover ${path}`, async () => {
      // Limit only the server read. Release capacity before automatic recovery.
      budget.start(33_500)
      const started = Date.now()
      // With no locale prefix the staff edge sends its bare root to Organizations.
      const staffRoot =
        index === 1 && PRODUCT_ADMIN_CONFIG.mode === 'host' && SERVED_LOCALES.length === 1
      const heading = staffRoot
        ? page.getByRole('heading', {
            level: 1,
            name: messages.organizationAccess.title,
            exact: true,
          })
        : dashboard
      const navigation = await page.goto(path.href)
      if (staffRoot) {
        const redirect = await navigation?.request().redirectedFrom()?.response()
        expect(redirect?.url()).toBe(path.href)
        expect(redirect?.status()).toBe(308)
      }
      await expect(waiting).toBeVisible()
      await expect(heading).toHaveCount(0)
      if (staffRoot) await expect(dashboard).toHaveCount(0)
      expect(reads).toHaveLength(4 + index)
      budget.release()
      await expect(heading).toBeVisible({ timeout: 12_000 })
      expect(Date.now() - started).toBeGreaterThanOrEqual(3000)
      await expect(menu).toBeVisible()
      await expect(page.getByRole('button', { name: new RegExp(user) })).toBeVisible()
      const canonical = new URL(
        staffRoot ? '/organizations' : path.pathname.replace(/\/$/, '') || '/',
        path.origin
      )
      await expect(page).toHaveURL(canonical.href)
      expect(reads).toHaveLength(5 + index)
      expect(reads.at(-1)).toBe(path.origin)
    })
  }
})

test('retries page admission during navigation under an already visible shell', async ({
  page,
}) => {
  const email = uniqueEmail('session-navigation')
  await signInPreparedAccount(page, email, { name: user })
  const menu = page.getByLabel(messages.account.menuLabel)
  await expect(menu).toBeVisible()
  const budget = probeBudget(email)
  budget.start(33_500)
  await page.getByRole('link', { name: messages.sessions.title, exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: /\d/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: messages.sessions.title })).toHaveCount(0)
  budget.release()
  await expect(page.getByRole('heading', { name: messages.sessions.title })).toBeVisible({
    timeout: 12_000,
  })
  await expect(menu).toBeVisible()
})

test('recovers the first browser read without reloading the document', async ({ page }) => {
  await signInPreparedAccount(page, uniqueEmail('session-retry'), { name: user })
  const requests: number[] = []
  await page.route(mePath, async (route) => {
    requests.push(Date.now())
    if (requests.length > 1) return route.continue()
    await route.fulfill({
      status: 429,
      headers: { 'Retry-After': '1' },
      json: { statusCode: 429, message: 'Rate limited', errorCode: 'RATE_LIMIT_EXCEEDED' },
    })
  })
  await page.reload()
  await expect(page.getByLabel(messages.account.menuLabel)).toBeVisible()
  expect(requests).toHaveLength(2)
  expect(requests[1]! - requests[0]!).toBeGreaterThanOrEqual(1000)
})

test('hides the previous account while confirming a new session after 429', async ({
  page,
  context,
}) => {
  await signInPreparedAccount(page, uniqueEmail('session-before'), { name: user })
  const before = page.getByRole('heading', { name: new RegExp(user) })
  await expect(before).toBeVisible()
  await expect(page.getByLabel(messages.account.menuLabel)).toBeVisible()

  await page.evaluate((name) => {
    let headingGone = false
    let labelGone = false
    document.documentElement.dataset.sessionRecovery = 'checking'
    const observer = new MutationObserver(() => {
      const heading = [...document.querySelectorAll('h1')].some((h) =>
        h.textContent?.includes(name)
      )
      const label = [...document.querySelectorAll('[aria-label]')].some((node) =>
        node.getAttribute('aria-label')?.includes(name)
      )
      if ((headingGone && heading) || (labelGone && label))
        document.documentElement.dataset.sessionRecovery = 'exposed'
      if (!heading) headingGone = true
      if (!label) labelGone = true
    })
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: ['aria-label'],
    })
  }, user)

  const pathname = new URL(page.url()).pathname
  let refreshStarted = false
  const releaseRefresh = Promise.withResolvers<void>()
  await page.route('**/*', async (route) => {
    if (
      route.request().headers().rsc === '1' &&
      new URL(route.request().url()).pathname === pathname
    ) {
      refreshStarted = true
      await releaseRefresh.promise
    }
    await route.continue()
  })
  let confirmations = 0
  await page.route(mePath, async (route) => {
    if (++confirmations > 1) return route.continue()
    await route.fulfill({
      status: 429,
      headers: { 'Retry-After': '1' },
      json: { statusCode: 429, message: 'Rate limited', errorCode: 'RATE_LIMIT_EXCEEDED' },
    })
  })

  const origin = new URL(page.url()).origin
  const anotherTab = await context.newPage()
  try {
    await logoutViaApi(context.request, origin)
    await signInPreparedAccount(anotherTab, uniqueEmail('session-after'), { name: 'New Account' })
    await page.bringToFront()
    await expect(page.getByRole('status').filter({ hasText: /\d/ })).toBeVisible()
    await expect(before).toHaveCount(0)
    await expect(page.getByRole('button', { name: new RegExp(user) })).toHaveCount(0)
    await expect.poll(() => refreshStarted).toBe(true)
    await expect(before).toHaveCount(0)
    releaseRefresh.resolve()
    await expect(page.getByRole('heading', { name: /New Account/ })).toBeVisible()
    await expect(before).toHaveCount(0)
    await expect(page.getByRole('button', { name: /New Account/ })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-session-recovery', 'checking')
    expect(confirmations).toBe(2)
  } finally {
    releaseRefresh.resolve()
    await anotherTab.close()
  }
})

for (const seconds of [1, 6]) {
  test(`returns to sign-in if a session ends during recovery after ${seconds}s`, async ({
    page,
    context,
  }) => {
    await signInPreparedAccount(page, uniqueEmail('session-expired'), { name: user })
    let reads = 0
    await page.route(mePath, async (route) => {
      const first = ++reads === 1
      if (!first) await context.clearCookies()
      await route.fulfill({
        status: first ? 429 : 401,
        headers: first ? { 'Retry-After': String(seconds) } : {},
        json: { statusCode: first ? 429 : 401, message: 'Session check refused' },
      })
    })
    if (seconds > 5) await page.emulateMedia({ colorScheme: 'dark' })
    await page.reload()
    if (seconds > 5) {
      const button = page.getByRole('button', { name: messages.common.retry, exact: true })
      await expect(button).toBeDisabled()
      await expectNoAxeViolations(page)
      await expect(button).toBeEnabled({ timeout: 10_000 })
      await button.focus()
      await button.press('Enter')
    }
    await expect(page).toHaveURL(new RegExp(productPath('/login') + '$'))
    await expect(page.getByRole('heading', { name: new RegExp(user) })).toHaveCount(0)
    expect(reads).toBe(2)
  })
}
