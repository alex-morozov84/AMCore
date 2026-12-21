// @vitest-environment node
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { coerceSupportedLocale, DEFAULT_LOCALE, localizedFrontendUrl } from '@amcore/shared'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { stubProductOrigins } from '@/test/product-origins'

import { readBrowserAuthAttempt } from './browser-auth-attempt'
import { changedBrowserContext } from './browser-binding.server'
import { handleBrowserOAuth } from './browser-login-handler'
import { recoverPublishedInvitedOAuth } from './invitation-oauth-recovery'
import { handleOAuthExchange } from './oauth-exchange-handler'
import { resolveProductWebContext } from './product-web-context.server'
import { callUpstreamOAuthExchange } from './upstream-oauth'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn(async () => new Headers()) }))
vi.mock('./upstream-oauth', () => ({
  callUpstreamOAuthExchange: vi.fn(),
  fetchCurrentUser: vi.fn(),
  UpstreamOAuthError: class UpstreamOAuthError extends Error {
    constructor(
      public status: number,
      public body: unknown
    ) {
      super('upstream oauth error')
    }
  },
}))
vi.mock('./invitation-oauth-recovery', () => ({ recoverPublishedInvitedOAuth: vi.fn() }))

vi.mock('./browser-auth-attempt', () => ({ readBrowserAuthAttempt: vi.fn() }))

function mockRefreshCookie(value: string | undefined) {
  vi.mocked(cookies).mockResolvedValue({
    get: vi.fn().mockReturnValue(value ? { value } : undefined),
  } as never)
}

function makeRequest(pathAndQuery: string): Request {
  return new Request(`http://next.internal/${pathAndQuery}`)
}

beforeEach(() => {
  vi.clearAllMocks()
  stubProductOrigins('https://app.example.test')
  vi.stubEnv('WEB_FRONTEND_CONTEXT_KEY', '<fake-test-context-key-with-at-least-32>')
  vi.mocked(recoverPublishedInvitedOAuth).mockResolvedValue(null)
  vi.mocked(readBrowserAuthAttempt).mockResolvedValue(null)
})

afterEach(() => vi.unstubAllEnvs())

async function runExchange(request: Request, locale: string) {
  request.headers.set('host', 'app.example.test')
  const context = resolveProductWebContext(new Headers({ host: 'app.example.test' }), 'site-auth')
  return handleOAuthExchange(
    request,
    {
      ticket: new URL(request.url).searchParams.get('ticket')!,
      locale: coerceSupportedLocale(locale),
    },
    context
  )
}

vi.mock('./browser-login-handler', () => ({ handleBrowserOAuth: vi.fn() }))

it.each(['missing', 'changed'] as const)(
  'returns to sign-in for a %s attempt without exchanging a ticket',
  async (state) => {
    mockRefreshCookie('rt-1')
    if (state === 'changed')
      vi.mocked(readBrowserAuthAttempt).mockRejectedValueOnce(changedBrowserContext())
    const response = await runExchange(makeRequest('en/auth/callback?ticket=t1'), 'en')
    expect(response.status).toBe(303)
    expect(new URL(response.headers.get('location')!).pathname).toBe('/en/login')
    expect(response.cookies.get('amcore_session')).toBeUndefined()
    expect(callUpstreamOAuthExchange).not.toHaveBeenCalled()
    expect(handleBrowserOAuth).not.toHaveBeenCalled()
  }
)

it('publishes the cookie from the current bound OAuth completion', async () => {
  mockRefreshCookie('rt-1')
  vi.mocked(readBrowserAuthAttempt).mockResolvedValueOnce({ record: { state: 'ready' } } as never)
  const completed = NextResponse.json({ user: { id: 'u1' } })
  completed.cookies.set('amcore_session', 'bound-fixture-session')
  vi.mocked(handleBrowserOAuth).mockResolvedValueOnce(completed)
  const response = await runExchange(makeRequest('en/auth/callback?ticket=t1'), 'en')
  expect(response.status).toBe(303)
  expect(response.cookies.get('amcore_session')?.value).toBe('bound-fixture-session')
  expect(response.cookies.get('refresh_token')?.value).toBe('')
  expect(handleBrowserOAuth).toHaveBeenCalledExactlyOnceWith(
    expect.any(Request),
    expect.any(Object),
    't1',
    'rt-1'
  )
})

it('preserves the project locale in an already published invited OAuth recovery', async () => {
  const origin = 'https://app.example.test'
  const flowId = 'f'.repeat(22)
  vi.mocked(recoverPublishedInvitedOAuth).mockResolvedValueOnce({ locale: DEFAULT_LOCALE, flowId })
  const response = await runExchange(
    new Request(`${origin}/auth/callback?ticket=t1`),
    DEFAULT_LOCALE
  )
  expect(response.status).toBe(303)
  expect(response.headers.get('location')).toBe(
    localizedFrontendUrl(origin, DEFAULT_LOCALE, `invite/flow/${flowId}`)
  )
  expect(response.headers.get('cache-control')).toBe('private, no-store')
})
