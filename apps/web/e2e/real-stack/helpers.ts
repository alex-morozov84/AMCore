import { type CatalogueLocale, DEFAULT_LOCALE, PRODUCT_ADMIN_CONFIG } from '@amcore/shared'
import { type APIRequestContext, type BrowserContext, expect, type Page } from '@playwright/test'

import { completeMfaSignIn } from '../shared/mfa-login'
import { isProductHome, messagesForLocale, productPath } from '../shared/product-settings'
import { activeTarget } from '../support/managed-target.mjs'
import {
  resetBrowserProbeDomainBudget,
  resetMfaDomainSourceBudgets,
} from '../support/mfa-domain-fixture.mjs'
import { preparePasswordAccount } from '../support/password-account'
import { prepareStaffAccess, type StaffMembership } from '../support/product-expectations'

/** Use a new test identity on each attempt, including Playwright retries. */
export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@e2e.amcore.test`
}

/** Satisfies `registerSchema`: min 8 chars, an uppercase letter, a digit. */
export const TEST_PASSWORD = 'Test1234Secure'

/** Prepare an isolated actor when the scenario starts with an existing account. */
export async function signInPreparedAccount(
  page: Page,
  email: string,
  options: Pick<
    NonNullable<Parameters<typeof preparePasswordAccount>[2]>,
    'name' | 'emailVerified'
  > = {}
) {
  const userId = await preparePasswordAccount(email, TEST_PASSWORD, options)
  expect(await loginViaUi(page, email)).toBe(200)
  await page.waitForURL(isProductHome)
  return userId
}

/**
 * `name` is genuinely optional (`registerSchema`, `packages/shared`) — the
 * name field is left blank when `options.name` is omitted, exercising the
 * real optional-field contract end to end. `register-and-logout.spec.ts`
 * does exactly that.
 */
export async function registerViaUi(
  page: Page,
  email: string,
  options: { name?: string; pageLocale?: CatalogueLocale } = {}
): Promise<void> {
  resetMfaDomainSourceBudgets()
  resetBrowserProbeDomainBudget()
  const labels = messagesForLocale(options.pageLocale ?? DEFAULT_LOCALE).auth
  await page.goto(productPath('/register', options.pageLocale))
  if (options.name) {
    await page.getByLabel(labels.name, { exact: true }).fill(options.name)
  }
  await page.getByRole('textbox', { name: labels.email, exact: true }).fill(email)
  await page.getByLabel(labels.password, { exact: true }).fill(TEST_PASSWORD)
  const registration = page.waitForResponse(
    (r) => new URL(r.url()).pathname.endsWith('/auth/register') && r.request().method() === 'POST'
  )
  await page.getByRole('button', { name: labels.register, exact: true }).click()
  const response = await registration
  if (response.status() !== 201) {
    const body = await response.json().catch(() => ({}))
    throw new Error(
      `Registration fixture rejected: status=${response.status()}, code=${body.errorCode ?? 'none'}, reference=${body.correlationId ?? 'none'}`
    )
  }
  expect(response.status()).toBe(201)
  // Callers may immediately close this context or assign a role to the new account.
  const { user } = await response.json()
  await page.waitForURL((url) => isProductHome(url, user.locale))
}

export async function loginViaUi(
  page: Page,
  email: string,
  options: {
    mfa?: 'complete' | 'manual' | 'required'
    origin?: string
    pageLocale?: CatalogueLocale
    surface?: 'console'
  } = {}
): Promise<number> {
  const path = productPath('/login', options.pageLocale)
  const labels = messagesForLocale(options.pageLocale ?? DEFAULT_LOCALE)
  await page.goto(options.origin ? new URL(path, options.origin).href : path)
  const fields =
    options.surface === 'console'
      ? {
          email: labels.console.loginEmail,
          password: labels.console.loginPassword,
          submit: labels.console.signIn,
        }
      : {
          email: labels.auth.email,
          password: labels.auth.password,
          submit: labels.auth.login,
        }
  await page.getByRole('textbox', { name: fields.email, exact: true }).fill(email)
  await page.getByLabel(fields.password, { exact: true }).fill(TEST_PASSWORD)
  const response = page.waitForResponse(
    (r) =>
      (!options.origin || new URL(r.url()).origin === options.origin) &&
      new URL(r.url()).pathname.endsWith('/auth/login') &&
      r.request().method() === 'POST'
  )
  await page.getByRole('button', { name: fields.submit, exact: true }).click()
  const status = (await response).status()
  if (options.mfa === 'required') expect(status).toBe(202)
  if (status === 202 && options.mfa !== 'manual') await completeMfaSignIn(page, email)
  return status
}

/** The source mode selects the admitted origin; missing staff transport is never a site fallback. */
export function productAdministrationOrigin(): string {
  const { product, staff } = activeTarget().origins
  if (PRODUCT_ADMIN_CONFIG.mode === 'path') return product
  if (!staff || staff === product)
    throw new Error('Host administration requires its admitted origin')
  return staff
}

/** Host administration needs its own real session in addition to the product session. */
export async function ensureAdministrationSession(
  context: BrowserContext,
  email: string,
  existing?: StaffMembership
) {
  if (PRODUCT_ADMIN_CONFIG.mode === 'path') return
  prepareStaffAccess(email, existing)
  const origin = productAdministrationOrigin()
  const page = await context.newPage()
  try {
    await loginViaUi(page, email, { origin })
    await page.waitForURL(
      (url) =>
        url.origin === origin && !url.pathname.endsWith('/login') && !url.pathname.endsWith('/mfa')
    )
  } catch (error) {
    // Keep the admission failure primary; the owning context still has its teardown.
    await page.close().catch(() => {})
    throw error
  }
  await page.close()
}

/** Sign out through the product shell's account menu (header), the only logout control there. */
export async function signOutViaUi(
  page: Page,
  locale: CatalogueLocale = DEFAULT_LOCALE
): Promise<void> {
  const messages = messagesForLocale(locale)
  await page.getByRole('button', { name: new RegExp(messages.account.menuLabel) }).click()
  await page.getByRole('menuitem', { name: messages.auth.logout, exact: true }).click()
}

/** Preserve the current-session fence when a fixture signs out without opening the menu. */
export async function logoutViaApi(
  request: APIRequestContext,
  origin: string,
  path = '/api/auth/logout'
) {
  const current = await request.get(new URL('/api/auth/me', origin).href)
  if (current.status() !== 200)
    throw new Error(
      `Current profile refused (${current.status()}): ${JSON.stringify(await probeRefusalEvidence())}`
    )
  const contextSession = current.headers()['x-amcore-context-session']
  expect(contextSession).toBeTruthy()
  const result = await request.post(new URL(path, origin).href, {
    headers: { Origin: origin, 'x-amcore-context-session': contextSession! },
  })
  if (result.status() !== 200)
    throw new Error(
      `Logout refused (${result.status()}): ${JSON.stringify(await probeRefusalEvidence())}`
    )
  return result
}

/** Establish the exact browser attempt before testing a credential endpoint directly. */
export async function postBrowserCredentials(
  request: APIRequestContext,
  origin: string,
  path: string,
  data: Record<string, unknown>
) {
  return browserCredentialRequest(request, path, {
    headers: { Origin: origin },
    data,
  })
}

/** Publish a real browser session without depending on public signup. */
export async function signInPreparedBrowserAccount(request: APIRequestContext, email: string) {
  await preparePasswordAccount(email, TEST_PASSWORD, { emailVerified: true })
  return postBrowserCredentials(request, activeTarget().origins.product, '/api/auth/login', {
    email,
    password: TEST_PASSWORD,
  })
}

/** Prepare ordinary credentials only. Invitation flows own a separate preparation route. */
export async function browserCredentialRequest(
  request: APIRequestContext,
  url: string,
  options: NonNullable<Parameters<APIRequestContext['post']>[1]>
) {
  const origin = options.headers?.origin ?? options.headers?.Origin
  if (!origin) throw new Error('Browser credential fixture requires its same-origin header')
  const target = new URL(url, origin)
  const route = /^\/api\/(auth|product-admin\/auth)\/(login|register)$/.exec(target.pathname)
  if (target.origin !== origin || !route || target.search)
    throw new Error('Expected an ordinary same-origin login or registration route')
  const registering = route[2] === 'register'
  if (registering) {
    resetMfaDomainSourceBudgets()
    resetBrowserProbeDomainBudget()
  }
  const bootstrap = await request.post(new URL(`/api/${route[1]}/browser-context`, origin).href, {
    headers: { Origin: origin },
    data: { intent: registering ? 'register' : 'sign-in' },
  })
  // Closed signup can be refused before credentials reach the registration route.
  if (!bootstrap.ok()) return bootstrap
  const preparation = await bootstrap.json()
  expect(
    preparation.kind,
    'Fixture must resolve active sessions and continuations explicitly'
  ).toBeUndefined()
  expect(preparation.attemptId).toEqual(expect.any(String))
  return request.post(target.href, {
    ...options,
    headers: { ...options.headers, 'x-amcore-login-attempt': preparation.attemptId },
  })
}

/** Read-only diagnostics: report only status counts, never metric labels, identities or credentials. */
export async function probeRefusalEvidence() {
  try {
    const target = activeTarget()
    const response = await fetch(`http://127.0.0.1:${target.ports.api}/api/v1/metrics`, {
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    })
    if (!response.ok) return { metricsStatus: response.status }
    const counts: Record<string, number> = {}
    for (const line of (await response.text()).split('\n')) {
      if (
        !line.startsWith('amcore_http_requests_total{') ||
        !line.includes('/auth/browser-publications/probe')
      )
        continue
      const status = /status_code="(\d{3})"/.exec(line)?.[1]
      const value = Number(line.slice(line.lastIndexOf(' ') + 1))
      if (status && Number.isFinite(value)) counts[status] = (counts[status] ?? 0) + value
    }
    return { probeStatusCounts: counts }
  } catch {
    return { metricsUnavailable: true }
  }
}
