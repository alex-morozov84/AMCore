import { randomUUID } from 'node:crypto'

import { DEFAULT_LOCALE } from '@amcore/shared'
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

vi.mock('./signup-policy', () => ({ getPublicSignupPolicy: vi.fn(async () => true) }))
vi.mock('server-only', () => ({}))

import { readBrowserAuthAttempt, updateBrowserAuthAttempt } from './browser-auth-attempt'
import { handleBrowserBootstrap } from './browser-bootstrap-handler'
import { anchorDigest, logoutConsoleReturnEntry, returnEntrySchema } from './console-return-entry'
import * as mfaSettings from './mfa-settings-handler'
import { resolveProductWebContext } from './product-web-context.server'
import { getWebRedisClient } from './redis-client'
import { redisFixtureSite, redisFixtureStaff } from './redis-integration-origins.testkit'

let container: StartedRedisContainer
beforeAll(async () => {
  container = await new RedisContainer('redis:7-alpine').start()
  vi.stubEnv('REDIS_URL', container.getConnectionUrl())
  vi.stubEnv('FRONTEND_URL', redisFixtureSite)
  vi.stubEnv('PRODUCT_ADMIN_ORIGIN', redisFixtureStaff)
  vi.stubEnv('WEB_FRONTEND_CONTEXT_KEY', '<fake-console-return-context-key-at-least-32>')
})
beforeEach(async () => (await getWebRedisClient()).flushDb())
afterEach(() => vi.unstubAllGlobals())
afterAll(async () => {
  await (await getWebRedisClient()).close()
  await container?.stop()
  vi.unstubAllEnvs()
})

it.each([false, true])(
  'allows explicit neutral fallback without inheriting a lost logout return (competitor=%s)',
  async (competitor) => {
    const anchor = 'a'.repeat(43)
    const freshAnchor = 'z'.repeat(43)
    const id = randomUUID()
    const generation = competitor ? 7 : 1
    const view = {
      contextId: 'context-A',
      generation,
      state: 'published',
      expiresAt: new Date(Date.now() + 600000).toISOString(),
    }
    function request(returnEntryId?: string) {
      return new Request(`${redisFixtureSite}/api/auth/browser-context`, {
        method: 'POST',
        headers: {
          host: new URL(redisFixtureSite).host,
          origin: redisFixtureSite,
          'content-type': 'application/json',
          cookie: `amcore_browser_context=${anchor}`,
        },
        body: JSON.stringify({
          intent: 'sign-in',
          entryKind: 'console',
          locale: DEFAULT_LOCALE,
          ...(returnEntryId ? { returnEntryId } : {}),
        }),
      })
    }
    const first = request(id)
    const context = resolveProductWebContext(first.headers, 'site-auth')
    const entry = returnEntrySchema.parse({
      version: 1,
      id,
      operationId: randomUUID(),
      receiptSecret: 'b'.repeat(43),
      origin: context.origin,
      audience: 'product',
      anchorHash: anchorDigest(anchor),
      sourceFingerprint: 'c'.repeat(64),
      sourceIntent: 'd'.repeat(64),
      userId: 'original-user',
      browser: {
        contextId: 'context-A',
        generation: 1,
        familyId: 'original-family',
        securityVersion: 1,
        audience: 'product',
      },
      destination: '/admin/profile',
      locale: DEFAULT_LOCALE,
      expiresAt: Date.now() + 600000,
      phase: 'logout_dispatched',
      attemptId: randomUUID(),
      pendingHandle: 'e'.repeat(43),
    })
    await (
      await getWebRedisClient()
    ).set(`${context.namespace}:console-return:v1:${id}`, JSON.stringify(entry))
    const upstream = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/bootstrap')) {
        const input = JSON.parse(String(init?.body)) as { binding?: string }
        return input.binding
          ? Response.json({ kind: 'existing', view })
          : Response.json({
              kind: 'created',
              binding: freshAnchor,
              view: { ...view, contextId: 'context-B', generation: 0, state: 'empty' },
            })
      }
      if (url.endsWith('/logout-result'))
        return Response.json({
          state: 'not_found',
          operationId: entry.operationId,
          returnEntryId: id,
        })
      if (url.endsWith('/logout-with-receipt'))
        return Response.json({
          state: 'logged_out',
          operationId: entry.operationId,
          returnEntryId: id,
          beforeGeneration: 1,
          afterGeneration: 2,
          contextId: entry.browser.contextId,
          audience: entry.audience,
        })
      throw new Error('Unexpected upstream request')
    })
    vi.stubGlobal('fetch', upstream)
    // Stale return intent prepares the same independent entry as ordinary sign-in.
    const freshRequest = first
    const fresh = await handleBrowserBootstrap(freshRequest, context)
    expect(fresh.status).toBe(200)
    expect(fresh.cookies.get('amcore_session')).toBeUndefined()
    expect(fresh.cookies.get('amcore_browser_context')?.value).toBe(freshAnchor)
    const pending = fresh.cookies.get('amcore_auth_pending')!
    const headers = new Headers(freshRequest.headers)
    headers.set('cookie', `amcore_browser_context=${freshAnchor}; ${pending.name}=${pending.value}`)
    const attempt = await readBrowserAuthAttempt(headers, context)
    expect(attempt?.record).toMatchObject({
      state: 'ready',
      browser: { contextId: 'context-B', generation: 0 },
      consoleEntry: { locale: DEFAULT_LOCALE },
    })
    expect(attempt?.record.consoleEntry?.proof).toBeUndefined()
    expect(attempt?.record.id).not.toBe(entry.attemptId)
    expect(
      upstream.mock.calls.filter(
        ([url]) => !url.endsWith('/bootstrap') && !url.endsWith('/logout-result')
      )
    ).toEqual([])
    const source = vi.spyOn(mfaSettings, 'settingsSource').mockResolvedValueOnce({
      sourceFingerprint: competitor ? 'f'.repeat(64) : entry.sourceFingerprint,
      contextSession: entry.sourceIntent,
      entry: { refreshToken: '<fake-test-refresh-token>' },
    } as Awaited<ReturnType<typeof mfaSettings.settingsSource>>)
    const remove = vi.spyOn(context.store, 'delete').mockResolvedValueOnce(undefined)
    const retry = new Request(`${redisFixtureSite}/api/auth/logout`, {
      method: 'POST',
      headers: {
        ...Object.fromEntries(first.headers),
        cookie: `amcore_browser_context=${anchor}; amcore_session=${'g'.repeat(43)}`,
        'x-amcore-context-session': entry.sourceIntent,
        'x-amcore-return-entry': id,
      },
      body: JSON.stringify({ returnEntryId: id }),
    })
    try {
      if (competitor) {
        await expect(logoutConsoleReturnEntry(retry, context)).rejects.toMatchObject({
          errorCode: 'AUTH_CONTEXT_CHANGED',
        })
      } else {
        const response = await logoutConsoleReturnEntry(retry, context)
        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ returnEntryId: id, state: 'logged_out' })
        expect(response.headers.get('set-cookie')).toBeNull()
      }
      const retries = upstream.mock.calls.filter(([url]) => url.endsWith('/logout-with-receipt'))
      expect(retries).toHaveLength(competitor ? 0 : 1)
      expect(remove).toHaveBeenCalledTimes(competitor ? 0 : 1)
    } finally {
      source.mockRestore()
      remove.mockRestore()
    }

    if (competitor) return
    const loggedOut = { ...view, state: 'logged_out', generation: 2 }
    const claimed = {
      state: 'claimed',
      operationId: entry.operationId,
      returnEntryId: id,
      beforeGeneration: 1,
      afterGeneration: 2,
      contextId: entry.browser.contextId,
      audience: entry.audience,
      neutralAttemptId: entry.attemptId,
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/bootstrap')) return Response.json({ kind: 'existing', view: loggedOut })
        if (url.endsWith('/logout-result') || url.endsWith('/return-claim'))
          return Response.json(claimed)
        throw new Error('Unexpected upstream request')
      })
    )
    const continued = await handleBrowserBootstrap(request(id), context)
    expect(continued.status).toBe(200)
    const cookie = continued.cookies.get('amcore_auth_pending')!
    const claimedHeaders = new Headers(first.headers)
    claimedHeaders.set('cookie', `amcore_browser_context=${anchor}; ${cookie.name}=${cookie.value}`)
    const selected = await readBrowserAuthAttempt(claimedHeaders, context)
    expect(selected?.record.consoleEntry?.proof?.returnEntryId).toBe(id)
    await updateBrowserAuthAttempt(
      selected!.handle,
      selected!.record,
      { ...selected!.record, state: 'starting' },
      context
    )
    const again = await handleBrowserBootstrap(request(id), context)
    expect(again.status).toBe(200)
    const freshCookie = again.cookies.get(cookie.name)!
    claimedHeaders.set(
      'cookie',
      `amcore_browser_context=${anchor}; ${freshCookie.name}=${freshCookie.value}`
    )
    const retried = await readBrowserAuthAttempt(claimedHeaders, context)
    expect(retried?.record.state).toBe('ready')
    expect(retried?.record.id).not.toBe(entry.attemptId)
    expect(retried?.record.consoleEntry?.proof).toBeUndefined()
  }
)
