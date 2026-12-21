// @vitest-environment node
import { NextResponse } from 'next/server'
import { DEFAULT_LOCALE, localizedFrontendUrl, productAdminPath } from '@amcore/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { prepareBrowserAuthAttempt } from './browser-bootstrap-handler'
import { ContextRequestError } from './context-errors'
import { SessionVaultUnavailableError } from './errors'
import { cancelInvitedOAuthForOrdinaryStart } from './invitation-auth-lifecycle'
import { proxyOAuthAuthorize, proxyOAuthCallback } from './oauth-provider-proxy'
import { type ProductWebContext } from './product-web-context.server'

vi.mock('server-only', () => ({}))
vi.mock('./browser-bootstrap-handler', () => ({
  prepareBrowserAuthAttempt: vi.fn(async () => {
    const response = NextResponse.json({
      attemptId: '01900000-0000-7000-8000-000000000000',
      browser: { contextId: 'ctx', generation: 0 },
    })
    response.cookies.set('amcore_browser_context', 'a'.repeat(43))
    return response
  }),
}))
vi.mock('./invitation-auth-lifecycle', () => ({ cancelInvitedOAuthForOrdinaryStart: vi.fn() }))
vi.mock('./dal', () => ({ getOptionalSessionEntry: vi.fn() }))

function fakeUpstream(init: {
  status?: number
  location?: string
  setCookie?: string[]
  body?: BodyInit | null
}): Response {
  const headers = new Headers()
  if (init.location) headers.set('location', init.location)
  return {
    status: init.status ?? 302,
    headers: {
      get: (name: string) => headers.get(name),
      getSetCookie: () => init.setCookie ?? [],
    },
    body: init.body ?? null,
  } as unknown as Response
}

const context = {
  frontend: 'site',
  audience: 'product',
  origin: 'https://example.test',
  apiHeaders: {},
} as ProductWebContext
beforeEach(() => vi.stubEnv('WEB_FRONTEND_CONTEXT_KEY', 'test-key-'.repeat(8)))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('proxyOAuthAuthorize', () => {
  it.each([
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site', referer: 'https://sibling.example.test/login' },
    { 'sec-fetch-site': 'none' },
    { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'iframe' },
    { 'sec-fetch-site': 'same-origin', 'sec-purpose': 'prefetch' },
    { 'sec-fetch-site': 'same-origin', purpose: '', 'sec-purpose': 'prefetch' },
    {},
  ] as ReadonlyArray<Record<string, string>>)(
    'refuses a navigation before changing OAuth or invitation state (%j)',
    async (headers) => {
      vi.mocked(cancelInvitedOAuthForOrdinaryStart).mockClear()
      vi.mocked(prepareBrowserAuthAttempt).mockClear()
      const request = new Request(`${context.origin}/api/auth/oauth/google`, { headers })
      const response = await proxyOAuthAuthorize(request, 'google', context)
      expect(response.status).toBe(403)
      expect(response.headers.has('set-cookie')).toBe(false)
      expect(cancelInvitedOAuthForOrdinaryStart).not.toHaveBeenCalled()
      expect(prepareBrowserAuthAttempt).not.toHaveBeenCalled()
    }
  )

  it('forwards to the backend init endpoint with manual redirect and relays Location + Set-Cookie', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      fakeUpstream({
        location: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x',
        setCookie: ['oauth_state=nonce-1; Path=/; HttpOnly; SameSite=Lax'],
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    const request = new Request('http://next.internal/api/auth/oauth/google', {
      headers: { 'accept-language': 'ru', 'sec-fetch-site': 'same-origin' },
    })
    const response = await proxyOAuthAuthorize(request, 'google', context)

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit]
    expect(url.toString()).toBe('http://localhost:5002/api/v1/auth/oauth/google')
    expect(init.redirect).toBe('manual')
    expect((init.headers as Headers).get('accept-language')).toBe('ru')

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth?client_id=x'
    )
    expect(response.headers.getSetCookie()).toContain(
      'oauth_state=nonce-1; Path=/; HttpOnly; SameSite=Lax'
    )
    expect(response.headers.getSetCookie()).toEqual(
      expect.arrayContaining([expect.stringContaining('amcore_browser_context=')])
    )
  })

  it.each([
    [{ kind: 'session_active' }, '/dashboard', null],
    [{ kind: 'resume_required', flowBinding: 'pending' }, '/mfa', 'pending'],
  ] as const)(
    'uses the existing browser entry for %j before contacting the provider',
    async (outcome, path, flow) => {
      vi.mocked(prepareBrowserAuthAttempt).mockResolvedValueOnce(NextResponse.json(outcome))
      const provider = vi.fn()
      vi.stubGlobal('fetch', provider)
      const request = new Request(
        `${context.origin}/api/auth/oauth/google?locale=${DEFAULT_LOCALE}`,
        {
          headers: { 'sec-fetch-site': 'same-origin' },
        }
      )
      const response = await proxyOAuthAuthorize(request, 'google', {
        ...context,
        entryPath: '/dashboard',
      })

      const expected = new URL(localizedFrontendUrl(context.origin, DEFAULT_LOCALE, path))
      if (flow) expected.searchParams.set('flow', flow)
      expect(response.status).toBe(303)
      expect(response.headers.get('location')).toBe(expected.href)
      expect(response.headers.has('set-cookie')).toBe(false)
      expect(provider).not.toHaveBeenCalled()
    }
  )

  it('redirects an admin OAuth start to login if Redis is unavailable', async () => {
    vi.mocked(prepareBrowserAuthAttempt).mockRejectedValueOnce(
      new SessionVaultUnavailableError(undefined)
    )
    const provider = vi.fn()
    vi.stubGlobal('fetch', provider)
    const origin = 'https://example.test'
    const loginPath = productAdminPath('/login')
    const request = new Request(
      `${origin}/api/product-admin/auth/oauth/google?locale=${DEFAULT_LOCALE}`,
      { headers: { 'sec-fetch-site': 'same-origin' } }
    )
    const response = await proxyOAuthAuthorize(request, 'google', {
      ...context,
      frontend: 'admin',
      origin,
      loginPath,
    })
    const expected = new URL(localizedFrontendUrl(origin, DEFAULT_LOCALE, loginPath))
    expected.searchParams.set('oauthError', 'OAUTH_PROVIDER_ERROR')
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe(expected.href)
    expect(provider).not.toHaveBeenCalled()
  })

  it.each(['site', 'admin'] as const)(
    'returns to the %s login form after OAuth start throttling or a callback outage',
    async (frontend) => {
      const current = {
        ...context,
        frontend,
        loginPath: frontend === 'site' ? '/login' : productAdminPath('/login'),
      }
      const root = frontend === 'site' ? '/api/auth' : '/api/product-admin/auth'
      const authorize = new Request(`${current.origin}${root}/oauth/google?locale=ru`, {
        headers: { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'document' },
      })
      const callback = new Request(`${current.origin}${root}/oauth/google/callback`, {
        headers: { cookie: 'NEXT_LOCALE=ru' },
      })
      vi.mocked(prepareBrowserAuthAttempt).mockRejectedValueOnce(
        new ContextRequestError(429, 'RATE_LIMIT_EXCEEDED', 30)
      )
      const backend = vi
        .fn()
        .mockResolvedValue(Response.json({ errorCode: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
      vi.stubGlobal('fetch', backend)
      const started = await proxyOAuthAuthorize(authorize, 'google', current)
      expect(backend).not.toHaveBeenCalled()
      expect(started.headers.get('retry-after')).toBe('30')
      const returned = await proxyOAuthCallback(callback, 'google', current)
      expect(backend).toHaveBeenCalledOnce()
      const expected = new URL(localizedFrontendUrl(current.origin, 'ru', current.loginPath))
      expected.searchParams.set('oauthError', 'OAUTH_PROVIDER_ERROR')
      for (const response of [started, returned]) {
        expect(response.status).toBe(303)
        expect(response.headers.get('location')).toBe(expected.href)
        expect(response.headers.has('set-cookie')).toBe(false)
        expect(await response.text()).toBe('')
      }
    }
  )

  it('keeps an invalid admin callback distinct from a temporary provider outage', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(Response.json({ errorCode: 'OAUTH_STATE_INVALID' }, { status: 401 }))
    )
    const request = new Request(`${context.origin}/api/product-admin/auth/oauth/apple/callback`, {
      method: 'POST',
    })
    const response = await proxyOAuthCallback(request, 'apple', {
      ...context,
      frontend: 'admin',
      loginPath: productAdminPath('/login'),
    })
    expect(response.status).toBe(303)
    expect(new URL(response.headers.get('location')!).searchParams.get('oauthError')).toBe(
      'OAUTH_STATE_INVALID'
    )
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringContaining('amcore_admin_oauth_state_apple=;'),
      expect.stringContaining('__Host-amcore_admin_oauth_refresh=;'),
    ])
  })

  it('preserves the query string on the upstream URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(fakeUpstream({}))
    vi.stubGlobal('fetch', fetchMock)

    await proxyOAuthAuthorize(
      new Request('http://next.internal/api/auth/oauth/google?foo=bar', {
        headers: { referer: `${context.origin}/en/login` },
      }),
      'google',
      context
    )

    const [url] = fetchMock.mock.calls[0] as [URL]
    expect(url.search).toBe('?foo=bar')
  })
})

describe('proxyOAuthCallback', () => {
  it('GET forwards the browser Cookie header upstream (needed for the binding-nonce check)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(fakeUpstream({ location: '/en/auth/callback?ticket=t1' }))
    vi.stubGlobal('fetch', fetchMock)

    const request = new Request(
      'http://next.internal/api/auth/oauth/google/callback?code=c&state=s',
      {
        headers: { cookie: 'oauth_state=nonce-1' },
      }
    )
    const response = await proxyOAuthCallback(request, 'google')

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit]
    expect(url.toString()).toBe(
      'http://localhost:5002/api/v1/auth/oauth/google/callback?code=c&state=s'
    )
    expect((init.headers as Headers).get('cookie')).toBe('oauth_state=nonce-1')
    expect(response.headers.get('location')).toBe('/en/auth/callback?ticket=t1')
  })

  it('rewrites the Apple binding cookie path on the callback leg too', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      fakeUpstream({
        setCookie: [
          'oauth_state_apple=; Path=/api/v1/auth/oauth/apple/callback; Expires=Thu, 01 Jan 1970',
        ],
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    const response = await proxyOAuthCallback(
      new Request('http://next.internal/api/auth/oauth/apple/callback', { method: 'POST' }),
      'apple'
    )

    expect(response.headers.get('set-cookie')).toContain('Path=/api/auth/oauth/apple/callback')
  })

  it('forwards a POST body and Content-Type for Apple form_post', async () => {
    const fetchMock = vi.fn().mockResolvedValue(fakeUpstream({}))
    vi.stubGlobal('fetch', fetchMock)

    const request = new Request('http://next.internal/api/auth/oauth/apple/callback', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'code=c&state=s',
    })
    await proxyOAuthCallback(request, 'apple')

    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit & { duplex?: string }]
    expect(init.method).toBe('POST')
    expect((init.headers as Headers).get('content-type')).toBe('application/x-www-form-urlencoded')
    expect(init.body).toBeInstanceOf(ReadableStream)
    expect(init.duplex).toBe('half')
  })

  it('rejects a POST for a non-form_post provider with 405, never reaching the backend', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const response = await proxyOAuthCallback(
      new Request('http://next.internal/api/auth/oauth/google/callback', { method: 'POST' }),
      'google',
      context
    )

    expect(response.status).toBe(405)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
