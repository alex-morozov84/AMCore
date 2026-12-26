// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { fetchBackendResponse } from '@/shared/api/backend-transport'

import { ContextRequestError } from './context-errors'
import { type ContextExecutorDeps, executeContextOperation } from './context-executor'
import { contextSessionBinding } from './context-session'
import { FakeVaultStore, freshRefresh, makeEntry } from './test-fakes.testkit'
import { SimpleLock } from './test-lock-fakes'
import { timeModeRoute } from './time-mode'

vi.mock('server-only', () => ({}))
vi.mock('@/shared/api/backend-transport', () => ({
  fetchBackendResponse: vi.fn(),
  getBackendBaseUrl: () => 'http://api.test',
}))

beforeEach(() => vi.stubEnv('WEB_FRONTEND_CONTEXT_KEY', 'test-key-'.repeat(8)))
afterEach(() => vi.unstubAllEnvs())
function boundHeaders(init?: HeadersInit) {
  const result = new Headers(init)
  result.set('cookie', `amcore_browser_context=${'a'.repeat(43)}`)
  return result
}
function fixture(stale = false) {
  const entry = makeEntry({
    audience: 'product',
    browser: {
      contextId: 'context-x',
      generation: 1,
      familyId: 'family-x',
      securityVersion: 0,
      audience: 'product',
    },
    userSnapshot: { id: 'actor-x', email: 'x@example.test' } as never,
    ...(stale && { accessTokenExpiresAt: Date.now() - 1000 }),
  })
  const store = new FakeVaultStore()
  store.seed('session-x', entry)
  const deps: ContextExecutorDeps & { fetch: typeof globalThis.fetch } = {
    store,
    lock: new SimpleLock(),
    verifyBinding: async () => undefined,
    upstreamRefresh: vi.fn(freshRefresh),
    readSessionId: vi.fn().mockResolvedValue('session-x'),
    apiBase: 'http://api.test',
    fetch: vi.fn().mockResolvedValue(Response.json({ name: 'Renamed' })),
  }
  vi.mocked(fetchBackendResponse).mockImplementation((url, _source, init) => deps.fetch(url, init))
  const get = vi.spyOn(store, 'get')
  return { deps, entry, get, expected: contextSessionBinding('session-x', entry) }
}

const operation = {
  method: 'PATCH' as const,
  path: '/api/v1/context-rehearsal/workspaces/org-a',
  organizationId: 'org-a',
  body: { name: 'Renamed' },
  schema: z.strictObject({ name: z.string() }),
}

describe('typed context executor', () => {
  it('rejects malformed or cross-origin preferences before session work and preserves access limits', async () => {
    const { deps, expected } = fixture()
    const origin = 'https://app.test'
    const patch = (from: string, value: unknown) =>
      timeModeRoute(
        new Request(origin + '/api/time-mode', {
          method: 'PATCH',
          headers: boundHeaders({
            origin: from,
            'content-type': 'application/json',
            'x-amcore-context-session': expected,
          }),
          body: JSON.stringify(value),
        }),
        deps,
        origin
      )
    const valid = { mode: 'local' }
    expect((await patch('https://other.test', valid)).status).toBe(403)
    expect((await patch(origin, { ...valid, userId: 'other' })).status).toBe(400)
    expect(deps.readSessionId).not.toHaveBeenCalled()
    deps.checkAccess = vi
      .fn()
      .mockRejectedValueOnce(new ContextRequestError(403, 'FORBIDDEN'))
      .mockRejectedValueOnce(new ContextRequestError(429, 'SERVICE_UNAVAILABLE', 42))
    expect((await patch(origin, valid)).status).toBe(403)
    const limited = await patch(origin, valid)
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('42')
    expect(deps.fetch).not.toHaveBeenCalled()
  })

  it('rejects a time change after the cookie switched sessions', async () => {
    const { deps, entry, expected } = fixture()
    const origin = 'https://app.test'
    const patch = (binding: string) =>
      timeModeRoute(
        new Request(origin + '/api/time-mode', {
          method: 'PATCH',
          headers: boundHeaders({
            origin,
            'content-type': 'application/json',
            'x-amcore-context-session': binding,
          }),
          body: JSON.stringify({ mode: 'utc' }),
        }),
        deps,
        origin
      )
    expect((await patch(contextSessionBinding('old-session', entry))).status).toBe(409)
    expect(deps.fetch).not.toHaveBeenCalled()
    vi.mocked(deps.fetch).mockResolvedValueOnce(Response.json({ mode: 'utc' }))
    expect((await patch(expected)).status).toBe(200)
    expect(deps.fetch).toHaveBeenCalledTimes(1)
  })

  it('checks a fresh captured entry once and repeats the primary check on the next request', async () => {
    const { deps, expected } = fixture()
    deps.fetch = vi
      .fn()
      .mockImplementation(() => Promise.resolve(Response.json({ name: 'Renamed' })))
    deps.verifyBinding = vi.fn().mockResolvedValue(undefined)
    const input = { expectedSession: expected, headers: boundHeaders() }
    await executeContextOperation(operation, input, deps)
    expect(deps.verifyBinding).toHaveBeenCalledTimes(1)
    await executeContextOperation(operation, input, deps)
    expect(deps.verifyBinding).toHaveBeenCalledTimes(2)
  })

  it('retains primary checks under the refresh lock and after refresh', async () => {
    const { deps, expected } = fixture(true)
    deps.verifyBinding = vi.fn().mockResolvedValue(undefined)
    await executeContextOperation(
      operation,
      { expectedSession: expected, headers: boundHeaders() },
      deps
    )
    expect(deps.verifyBinding).toHaveBeenCalledTimes(3)
    expect(deps.upstreamRefresh).toHaveBeenCalledTimes(1)
  })

  it('refuses revocation during refresh before a resource request', async () => {
    const { deps, expected } = fixture(true)
    deps.verifyBinding = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Primary revoked refreshed family'))
    await expect(
      executeContextOperation(
        operation,
        { expectedSession: expected, headers: boundHeaders() },
        deps
      )
    ).rejects.toThrow('Primary revoked refreshed family')
    expect(deps.fetch).not.toHaveBeenCalled()
  })

  it('enforces separate upstream and envelope byte budgets including Unicode at the exact boundary', async () => {
    const { deps, expected } = fixture()
    const apiBytes = 245760
    const name = 'я'.repeat(Math.floor((apiBytes - 11) / 2)) + 'a'.repeat((apiBytes - 11) % 2)
    const data = { name }
    expect(new TextEncoder().encode(JSON.stringify(data)).byteLength).toBe(apiBytes)
    const envelopeBytes = new TextEncoder().encode(
      JSON.stringify({ binding: expected, data })
    ).byteLength
    const bounded = { ...operation, responseBytes: apiBytes, envelopeBytes: 262144 }
    deps.fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json(data)))
    const input = { expectedSession: expected, headers: boundHeaders() }
    expect((await executeContextOperation(bounded, input, deps)).data).toEqual(data)
    await expect(
      executeContextOperation({ ...bounded, envelopeBytes: envelopeBytes - 1 }, input, deps)
    ).rejects.toMatchObject({ status: 502 })
    deps.fetch = vi.fn().mockResolvedValue(Response.json({ name: name + 'a' }))
    await expect(executeContextOperation(bounded, input, deps)).rejects.toMatchObject({
      status: 502,
    })
  })

  it('preserves exact202 invitation acknowledgment with code-owned operation proof', async () => {
    const { deps, expected } = fixture()
    const operationId = '01900000-0000-7000-8000-000000000000'
    deps.fetch = vi.fn().mockResolvedValue(Response.json({ status: 'invited' }, { status: 202 }))
    const result = await executeContextOperation(
      {
        method: 'POST',
        path: '/api/v1/organizations/org-a/invites',
        organizationId: 'org-a',
        body: { email: 'recipient@example.test' },
        invitationOperationId: operationId,
        successStatus: 202,
        schema: z.strictObject({ status: z.literal('invited') }),
      },
      {
        expectedSession: expected,
        headers: boundHeaders({ 'x-invitation-operation-id': 'browser-unvalidated-id' }),
      },
      deps
    )
    expect(result.data).toEqual({ status: 'invited' })
    const headers = vi.mocked(deps.fetch!).mock.calls[0]![1]!.headers as Headers
    expect(headers.get('x-invitation-operation-id')).toBe(operationId)
  })

  it('maps genuinely empty204 to a typed envelope and rejects another2xx or a body', async () => {
    const { deps, expected } = fixture()
    const revoke = {
      method: 'DELETE' as const,
      path: '/api/v1/organizations/org-a/invites/invite-a',
      organizationId: 'org-a',
      bodyMode: 'empty' as const,
      successStatus: 204 as const,
      acknowledgment: { status: 'revoked' as const },
      schema: z.strictObject({ status: z.literal('revoked') }),
    }
    deps.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    expect(
      await executeContextOperation(
        revoke,
        { expectedSession: expected, headers: boundHeaders() },
        deps
      )
    ).toEqual({ binding: expected, data: { status: 'revoked' } })
    deps.fetch = vi.fn().mockResolvedValue(Response.json({ status: 'revoked' }, { status: 200 }))
    await expect(
      executeContextOperation(revoke, { expectedSession: expected, headers: boundHeaders() }, deps)
    ).rejects.toMatchObject({ status: 502, errorCode: 'INVALID_UPSTREAM_RESPONSE' })
    deps.fetch = vi.fn().mockResolvedValue({ ok: true, status: 204, body: new ReadableStream() })
    await expect(
      executeContextOperation(revoke, { expectedSession: expected, headers: boundHeaders() }, deps)
    ).rejects.toMatchObject({ status: 502 })
  })

  it('rejects another actor and same-actor re-login before refresh/domain work', async () => {
    for (const actorId of ['actor-x', 'actor-y']) {
      const { deps, entry, expected } = fixture(true)
      ;(deps.store as FakeVaultStore).seed('session-y', {
        ...entry,
        userSnapshot: { ...entry.userSnapshot, id: actorId },
      })
      deps.readSessionId = vi.fn().mockResolvedValue('session-y')
      await expect(
        executeContextOperation(
          operation,
          { expectedSession: expected, headers: boundHeaders() },
          deps
        )
      ).rejects.toMatchObject({ status: 409 })
      expect(deps.upstreamRefresh).not.toHaveBeenCalled()
      expect(deps.fetch).not.toHaveBeenCalled()
    }
  })

  it('lets safe shared refresh finish CAS after caller retirement without starting the domain call', async () => {
    const { deps, expected } = fixture(true)
    let resolve!: (value: Awaited<ReturnType<typeof freshRefresh>>) => void
    deps.upstreamRefresh = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<typeof freshRefresh>>>((done) => {
          resolve = done
        })
    )
    const controller = new AbortController()
    const pending = executeContextOperation(
      operation,
      { expectedSession: expected, headers: boundHeaders(), signal: controller.signal },
      deps
    )
    await vi.waitFor(() => expect(deps.upstreamRefresh).toHaveBeenCalledTimes(1))
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    resolve(await freshRefresh())
    await vi.waitFor(async () =>
      expect(await deps.store.get('session-x')).toMatchObject({ version: 2 })
    )
    expect(deps.fetch).not.toHaveBeenCalled()
  })
  it('makes native 0 switch / 1 PATCH / 0 refresh and reuses one captured vault read', async () => {
    const { deps, entry, expected, get } = fixture()
    const result = await executeContextOperation(
      operation,
      {
        expectedSession: expected,
        headers: boundHeaders({
          'x-amcore-organization-id': 'org-b',
          'x-amcore-context-session': 'browser',
          authorization: 'Bearer browser',
          cookie: 'foreign',
          'x-forwarded-for': 'foreign',
        }),
      },
      deps
    )
    expect(result).toEqual({ binding: expected, data: { name: 'Renamed' } })
    expect(get).toHaveBeenCalledTimes(1)
    expect(deps.upstreamRefresh).not.toHaveBeenCalled()
    expect(deps.fetch).toHaveBeenCalledTimes(1)
    const [url, init] = vi.mocked(deps.fetch!).mock.calls[0]!
    expect(url).toBe('http://api.test/api/v1/context-rehearsal/workspaces/org-a')
    expect(init!.method).toBe('PATCH')
    const headers = init!.headers as Headers
    expect(headers.get('authorization')).toBe(`Bearer ${entry.accessToken}`)
    expect(headers.get('x-amcore-organization-id')).toBe('org-a')
    for (const stripped of ['cookie', 'x-forwarded-for', 'x-amcore-context-session'])
      expect(headers.has(stripped)).toBe(false)
    expect(JSON.parse(init!.body as string)).toEqual({ name: 'Renamed' })
  })

  it('rejects missing binding before cookie/vault and changed identity before refresh/domain', async () => {
    const { deps, get } = fixture(true)
    await expect(
      executeContextOperation(
        operation,
        { expectedSession: undefined, headers: boundHeaders() },
        deps
      )
    ).rejects.toMatchObject({ status: 400 })
    expect(deps.readSessionId).not.toHaveBeenCalled()
    expect(get).not.toHaveBeenCalled()
    expect(deps.fetch).not.toHaveBeenCalled()
    await expect(
      executeContextOperation(
        operation,
        { expectedSession: '0'.repeat(64), headers: boundHeaders() },
        deps
      )
    ).rejects.toMatchObject({ status: 409 })
    expect(deps.upstreamRefresh).not.toHaveBeenCalled()
    expect(deps.fetch).not.toHaveBeenCalled()
  })

  it('refreshes at most once and keeps identity binding across CAS/version rotation', async () => {
    const { deps, expected } = fixture(true)
    await executeContextOperation(
      operation,
      { expectedSession: expected, headers: boundHeaders() },
      deps
    )
    expect(deps.upstreamRefresh).toHaveBeenCalledTimes(1)
    expect(deps.fetch).toHaveBeenCalledTimes(1)
    const rotated = await vi.mocked(deps.upstreamRefresh).mock.results[0]!.value
    expect(
      (vi.mocked(deps.fetch!).mock.calls[0]![1]!.headers as Headers).get('authorization')
    ).toBe(`Bearer ${rotated.accessToken}`)
  })

  it('rejects malformed target before cookie/vault/refresh/domain', async () => {
    const { deps, expected } = fixture()
    await expect(
      executeContextOperation(
        { ...operation, organizationId: '../foreign' },
        { expectedSession: expected, headers: boundHeaders() },
        deps
      )
    ).rejects.toMatchObject({ status: 400 })
    expect(deps.readSessionId).not.toHaveBeenCalled()
    expect(deps.upstreamRefresh).not.toHaveBeenCalled()
    expect(deps.fetch).not.toHaveBeenCalled()
  })

  it('caller abort during vault lookup cannot start a later domain callback', async () => {
    const { deps, expected } = fixture()
    let resolve!: (value: ReturnType<typeof makeEntry>) => void
    deps.store.get = vi.fn(
      () =>
        new Promise<ReturnType<typeof makeEntry>>((done) => {
          resolve = done
        })
    )
    const controller = new AbortController()
    const pending = executeContextOperation(
      operation,
      { expectedSession: expected, headers: boundHeaders(), signal: controller.signal },
      deps
    )
    await vi.waitFor(() => expect(deps.store.get).toHaveBeenCalled())
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    resolve(makeEntry({ userSnapshot: { id: 'actor-x' } as never }))
    await Promise.resolve()
    expect(deps.fetch).not.toHaveBeenCalled()
  })
  it('requires exact200 acknowledgment for member writes, rejects201/204 without replay', async () => {
    for (const status of [201, 204]) {
      const { deps, expected } = fixture()
      deps.fetch = vi
        .fn()
        .mockResolvedValue(
          status === 204
            ? new Response(null, { status })
            : Response.json({ name: 'Renamed' }, { status })
        )
      await expect(
        executeContextOperation(
          { ...operation, successStatus: 200 },
          { expectedSession: expected, headers: boundHeaders() },
          deps
        )
      ).rejects.toMatchObject({ status: 502, errorCode: 'INVALID_UPSTREAM_RESPONSE' })
      expect(deps.fetch).toHaveBeenCalledTimes(1)
    }
  })
  it('bounds the final response envelope including binding at1048576/1048577 bytes', async () => {
    for (const bytes of [1048576, 1048577]) {
      const { deps, expected } = fixture()
      const empty = JSON.stringify({ binding: expected, data: { name: '' } })
      deps.fetch = vi
        .fn()
        .mockResolvedValue(Response.json({ name: 'x'.repeat(bytes - Buffer.byteLength(empty)) }))
      const pending = executeContextOperation(
        { ...operation, responseBytes: 1048576 },
        { expectedSession: expected, headers: boundHeaders() },
        deps
      )
      if (bytes === 1048576) {
        const result = await pending
        expect(Buffer.byteLength(JSON.stringify(result))).toBe(bytes)
      } else await expect(pending).rejects.toMatchObject({ status: 502 })
      expect(deps.fetch).toHaveBeenCalledTimes(1)
    }
  })
  it('canonicalizes Retry-After on safe503 while preserving uncertain write code', async () => {
    const { deps, expected } = fixture()
    deps.fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { errorCode: 'MEMBER_ROLES_SAVE_UNAVAILABLE' },
          { status: 503, headers: { 'Retry-After': '2.1' } }
        )
      )
    await expect(
      executeContextOperation(
        operation,
        { expectedSession: expected, headers: boundHeaders() },
        deps
      )
    ).rejects.toMatchObject({
      status: 503,
      errorCode: 'MEMBER_ROLES_SAVE_UNAVAILABLE',
      retryAfterSeconds: 3,
    })
    expect(deps.fetch).toHaveBeenCalledTimes(1)
  })
  it.each(['100%', 'Legal / Finance', 'A\\B'])(
    'preserves literal search query %s',
    async (search) => {
      const { deps, expected } = fixture()
      await executeContextOperation(
        {
          ...operation,
          path: operation.path.split('?')[0] + '?' + new URLSearchParams({ search }),
        },
        { expectedSession: expected, headers: boundHeaders() },
        deps
      )
      const sent = new URL(String(vi.mocked(deps.fetch!).mock.calls[0]![0]))
      expect(sent.searchParams.get('search')).toBe(search)
      expect(deps.fetch).toHaveBeenCalledTimes(1)
    }
  )
  it.each([
    '/api/v1/../auth',
    '/api/v1/%2e%2e/auth',
    '/api/v1/org%2fother',
    '/api/v1/org%5cother',
    '/api/v1/%252e',
    'https://evil.test/api/v1/',
    '//evil.test/api/v1/',
  ])('rejects malicious pathname %s before credentials', async (path) => {
    const { deps, expected } = fixture()
    await expect(
      executeContextOperation(
        { ...operation, path },
        { expectedSession: expected, headers: boundHeaders() },
        deps
      )
    ).rejects.toMatchObject({ status: 400 })
    expect(deps.readSessionId).not.toHaveBeenCalled()
    expect(deps.fetch).not.toHaveBeenCalled()
  })
})

describe('closed administrator conflict projection', () => {
  it('passes only explicitly declared bounded conflict details and drops arbitrary metadata', async () => {
    const { deps, expected } = fixture()
    deps.fetch = vi.fn().mockImplementation(async () =>
      Response.json(
        {
          errorCode: 'ADMIN_INVITATION_ALREADY_PENDING',
          details: {
            supersedesInvite: { id: 'invite-x', generation: 2 },
            reason: 'must-not-leak',
            email: 'person@example.test',
          },
        },
        { status: 409 }
      )
    )
    const schema = z.object({
      supersedesInvite: z.strictObject({
        id: z.string().max(128),
        generation: z.number().int().positive(),
      }),
    })
    await expect(
      executeContextOperation(
        { ...operation, errorDetails: { code: 'ADMIN_INVITATION_ALREADY_PENDING', schema } },
        { expectedSession: expected, headers: boundHeaders() },
        deps
      )
    ).rejects.toMatchObject({
      status: 409,
      details: { supersedesInvite: { id: 'invite-x', generation: 2 } },
    })
    await expect(
      executeContextOperation(
        operation,
        { expectedSession: expected, headers: boundHeaders() },
        deps
      )
    ).rejects.toMatchObject({ status: 409, details: undefined })
  })
})

// The code-owned member-key deadline includes vault refresh, dispatch and parsing.
it('allows a member-key acknowledgment after the generic five-second deadline', async () => {
  vi.useFakeTimers()
  try {
    const { deps, expected } = fixture()
    deps.fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) =>
          setTimeout(() => resolve(Response.json({ name: 'Renamed' })), 6500)
        )
    )
    const pending = executeContextOperation(
      { ...operation, timeoutMs: 15000 },
      { expectedSession: expected, headers: boundHeaders() },
      deps
    )
    await vi.advanceTimersByTimeAsync(6500)
    await expect(pending).resolves.toMatchObject({ data: { name: 'Renamed' } })
  } finally {
    vi.useRealTimers()
  }
})
