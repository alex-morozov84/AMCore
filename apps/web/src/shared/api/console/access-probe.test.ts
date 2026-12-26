vi.mock('next/headers', () => ({ headers: vi.fn(async () => boundHeaders()) }))
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { getOptionalSessionEntry } from '@/shared/api/bff/dal'
import {
  SessionLockTimeoutError,
  SessionNotFoundError,
  SessionStageTimeoutError,
  SessionVaultUnavailableError,
} from '@/shared/api/bff/errors'
import { ADMIN_CONSOLE_CONFIG } from '@/shared/lib/admin-console-topology'

import { probeConsoleAccess, probeConsoleAccessWithToken } from './access-probe'
import { getConsoleSessionEntry } from './session'

// `./access-probe` imports `./access-token`, which also exports
// `getConsoleAwareUser` (unused here) backed by `dal.ts` - mocked wholesale
// so this test never pulls in `dal.ts`'s own transitive next-intl
// navigation import, unresolvable in this test environment.
vi.mock('@/shared/api/bff/dal', () => ({
  getOptionalSession: vi.fn(),
  getOptionalSessionEntry: vi.fn(),
}))
vi.mock('./session', () => ({
  getConsoleAccessToken: vi.fn(),
  getConsoleSessionEntry: vi.fn(),
}))

const mockedAccessToken = vi.mocked(getOptionalSessionEntry)
const mockedConsoleAccessToken = vi.mocked(getConsoleSessionEntry)
function boundHeaders() {
  return new Headers({
    cookie: `amcore_browser_context=${'a'.repeat(43)}; __Host-amcore_console_context=${'b'.repeat(43)}`,
  })
}
function boundEntry(accessToken: string) {
  const audience = mutableConfig.mode === 'host' ? 'console' : 'product'
  return {
    accessToken,
    audience,
    browser: { audience, contextId: 'ctx', generation: 1, familyId: 'family', securityVersion: 0 },
  } as never
}
const mutableConfig = ADMIN_CONSOLE_CONFIG as { mode: 'disabled' | 'path' | 'host' }
const originalMode = ADMIN_CONSOLE_CONFIG.mode

describe('probeConsoleAccess', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.stubEnv('WEB_FRONTEND_CONTEXT_KEY', 'test-key-'.repeat(8))
    mutableConfig.mode = 'path'
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    mutableConfig.mode = originalMode
  })

  it('fails closed without a server-held bearer credential', async () => {
    mockedAccessToken.mockResolvedValue(null)

    const status = await probeConsoleAccess()

    expect(status).toEqual({ kind: 'denied', status: 401 })
  })

  it('denies a retained logged-out cookie before any policy request', async () => {
    mutableConfig.mode = 'host'
    mockedConsoleAccessToken.mockRejectedValue(new SessionNotFoundError('unavailable'))
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(probeConsoleAccess()).resolves.toEqual({ kind: 'denied', status: 401 })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('forwards only the no-content success status', async () => {
    mockedAccessToken.mockResolvedValue(boundEntry('access-token'))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))

    const status = await probeConsoleAccess()

    expect(status).toEqual({ kind: 'admitted' })
  })

  it.each([401, 403])('forwards expected policy denial %i without a body', async (status) => {
    mockedAccessToken.mockResolvedValue(boundEntry('access-token'))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })))

    const result = await probeConsoleAccess()

    expect(result).toEqual({ kind: 'denied', status })
  })

  it('fails closed when the policy probe is unavailable', async () => {
    mockedAccessToken.mockResolvedValue(boundEntry('access-token'))
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('unreachable')))

    const status = await probeConsoleAccess()

    expect(status).toEqual({ kind: 'indeterminate' })
  })

  it.each([
    ['an unreachable session store', new SessionVaultUnavailableError(new Error('down'))],
    ['an admission deadline', new SessionStageTimeoutError('vault read')],
    ['a refresh lock timeout', new SessionLockTimeoutError('s1')],
  ])('reports %s as temporarily unavailable, not as denied', async (_name, error) => {
    mockedAccessToken.mockRejectedValue(error)
    await expect(probeConsoleAccess()).resolves.toEqual({ kind: 'upstream-unavailable' })
  })

  it('does not disclose an unexpected upstream response', async () => {
    mockedAccessToken.mockResolvedValue(boundEntry('access-token'))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('unexpected', { status: 500 })))

    const status = await probeConsoleAccess()

    expect(status).toEqual({ kind: 'indeterminate' })
  })

  it('fails closed when server-held bearer acquisition rejects', async () => {
    mockedAccessToken.mockRejectedValue(new Error('vault unavailable'))

    await expect(probeConsoleAccess()).resolves.toEqual({ kind: 'indeterminate' })
  })

  it('uses only the console-held bearer in host mode', async () => {
    mutableConfig.mode = 'host'
    mockedConsoleAccessToken.mockResolvedValue(boundEntry('console-token'))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))

    await expect(probeConsoleAccess()).resolves.toEqual({ kind: 'admitted' })

    expect(mockedAccessToken).not.toHaveBeenCalled()
    expect(new Headers(vi.mocked(fetch).mock.calls[0]?.[1]?.headers).get('authorization')).toBe(
      'Bearer console-token'
    )
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:5002/api/v1/admin/access',
      expect.objectContaining({ headers: expect.any(Headers), redirect: 'error' })
    )
  })

  it('preserves the retry delay for the captured bearer without changing the page verdict', async () => {
    mockedAccessToken.mockResolvedValue(boundEntry('access-token'))
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(new Response(null, { status: 429, headers: { 'retry-after': '32' } }))
        )
    )
    await expect(probeConsoleAccessWithToken('access-token', boundHeaders())).resolves.toEqual({
      kind: 'upstream-unavailable',
      status: 429,
      retryAfterSeconds: 32,
    })
    await expect(probeConsoleAccess()).resolves.toEqual({ kind: 'indeterminate' })
  })

  it('preserves only an explicit upstream 503 as unavailable', async () => {
    mockedAccessToken.mockResolvedValue(boundEntry('access-token'))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })))

    await expect(probeConsoleAccess()).resolves.toEqual({ kind: 'upstream-unavailable' })
  })
})
