import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { apiClient, ApiRequestError } from '@/shared/api/http-client'
import { currentUserKey, type QueryOwner } from '@/shared/api/query-session'

import { type Source, useTimePreference } from './time-mode'

type Input = QueryOwner & { source?: Source }
const owner: Input = { userId: 'one', contextSession: 'a'.repeat(64) }
function reply(who: QueryOwner, mode: 'utc' | 'local') {
  return { binding: who.contextSession, data: { mode } }
}
function setup(source: Source = 'product') {
  const client = new QueryClient()
  function publish(who: QueryOwner) {
    client.setQueryData(currentUserKey, {
      user: { id: who.userId },
      contextSession: who.contextSession,
    })
  }
  publish(owner)
  const hook = renderHook((who: Input) => useTimePreference(who, who.source ?? source), {
    initialProps: owner,
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
  return { ...hook, client, publish }
}
afterEach(() => vi.restoreAllMocks())
describe('account time ownership', () => {
  it.each(['one', 'two'])('discards a late save after a new session for %s', async (userId) => {
    const next = { userId, contextSession: 'b'.repeat(64) }
    const write = Promise.withResolvers<ReturnType<typeof reply>>()
    vi.spyOn(apiClient, 'get')
      .mockResolvedValueOnce(reply(owner, 'local'))
      .mockResolvedValue(reply(next, 'local'))
    const patch = vi.spyOn(apiClient, 'patch').mockReturnValue(write.promise)
    const saved = vi.fn()
    const { result, rerender, client, publish } = setup()
    await waitFor(() => expect(result.current.mode).toBe('local'))
    act(() => result.current.setMode?.('utc', saved))
    await waitFor(() => expect(patch).toHaveBeenCalledOnce())
    publish(next)
    rerender(next)
    await waitFor(() => expect(result.current.mode).toBe('local'))
    write.resolve(reply(owner, 'utc'))
    await waitFor(() => expect(client.isMutating()).toBe(0))
    expect(saved).not.toHaveBeenCalled()
    expect(result.current.mode).toBe('local')
  })
  it.each([
    ['initial', 'storage'],
    ['focus', 'storage'],
    ['initial', 'return'],
    ['focus', 'return'],
    ['initial', 'return without storage'],
  ])('supersedes a stale %s read on %s', async (phase, trigger) => {
    const old = Promise.withResolvers<ReturnType<typeof reply>>()
    const get = vi.spyOn(apiClient, 'get')
    if (phase === 'focus') get.mockResolvedValueOnce(reply(owner, 'local'))
    get.mockReturnValueOnce(old.promise).mockResolvedValue(reply(owner, 'utc'))
    const { result } = setup()
    if (phase === 'focus') {
      await waitFor(() => expect(result.current.mode).toBe('local'))
      act(() => {
        window.dispatchEvent(new Event('focus'))
      })
    }
    const before = phase === 'focus' ? 2 : 1
    expect(get).toHaveBeenCalledTimes(before)
    const hidden = vi.spyOn(document, 'hidden', 'get')
    const visibility = (value: boolean) => {
      hidden.mockReturnValue(value)
      document.dispatchEvent(new Event('visibilitychange'))
    }
    act(() => {
      if (trigger !== 'storage') visibility(true)
      if (trigger !== 'return without storage')
        window.dispatchEvent(new StorageEvent('storage', { key: 'amcore-time-mode-changed' }))
      if (trigger !== 'storage') {
        expect(get).toHaveBeenCalledTimes(before)
        visibility(false)
        window.dispatchEvent(new Event('focus'))
      }
    })
    await act(async () => {
      old.resolve(reply(owner, 'local'))
      await old.promise
    })
    await waitFor(() => expect(result.current.mode).toBe('utc'))
    expect(get).toHaveBeenCalledTimes(before + 1)
  })
  it.each(['one', 'two'])('isolates a late refusal from a new session for %s', async (userId) => {
    const next = { userId, contextSession: 'b'.repeat(64) }
    const write = Promise.withResolvers<ReturnType<typeof reply>>()
    vi.spyOn(apiClient, 'get')
      .mockResolvedValueOnce(reply(owner, 'local'))
      .mockResolvedValueOnce(reply(next, 'utc'))
      .mockResolvedValue(reply(next, 'local'))
    const patch = vi
      .spyOn(apiClient, 'patch')
      .mockReturnValueOnce(write.promise)
      .mockResolvedValue(reply(next, 'local'))
    const saved = vi.fn()
    const { result, rerender, client, publish } = setup()
    await waitFor(() => expect(result.current.mode).toBe('local'))
    act(() => result.current.setMode?.('utc', saved))
    await waitFor(() => expect(patch).toHaveBeenCalledOnce())
    publish(next)
    rerender(next)
    await waitFor(() => expect(result.current.mode).toBe('utc'))
    write.reject(new ApiRequestError(503, undefined, 90))
    await waitFor(() => expect(client.isMutating()).toBe(0))
    expect(result.current.retryAt).toBe(0)
    expect(saved).not.toHaveBeenCalled()
    act(() => result.current.setMode?.('local', saved))
    await waitFor(() => expect(result.current.mode).toBe('local'))
    expect(patch).toHaveBeenCalledTimes(2)
    expect(saved).toHaveBeenCalledOnce()
  })
  it.each([429, 503])('honours a newer GET %i when the write completes', async (status) => {
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    const write = Promise.withResolvers<ReturnType<typeof reply>>()
    const patch = vi.spyOn(apiClient, 'patch').mockReturnValue(write.promise)
    const get = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce(reply(owner, 'local'))
      .mockRejectedValueOnce(new ApiRequestError(status, undefined, 90))
      .mockResolvedValue(reply(owner, 'utc'))
    const { result } = setup()
    const saved = vi.fn()
    await waitFor(() => expect(result.current.mode).toBe('local'))
    act(() => result.current.setMode?.('utc', saved))
    await waitFor(() => expect(patch).toHaveBeenCalledOnce())
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    await waitFor(() => expect(result.current.retryAt).toBe(now + 90000))
    write.resolve(reply(owner, 'utc'))
    await waitFor(() => expect(result.current.mode).toBe('utc'))
    expect(saved).toHaveBeenCalledOnce()
    clock.mockReturnValue(now + 89999)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new StorageEvent('storage', { key: 'amcore-time-mode-changed' }))
      result.current.refresh?.()
      result.current.setMode?.('local', saved)
    })
    expect(get).toHaveBeenCalledTimes(2)
    expect(patch).toHaveBeenCalledOnce()
    clock.mockReturnValue(now + 90000)
    act(() => result.current.refresh?.())
    await waitFor(() => expect(get).toHaveBeenCalledTimes(3))
  })
  it('leaves a current pause behind on another surface of the same session', async () => {
    vi.spyOn(apiClient, 'get')
      .mockRejectedValueOnce(new ApiRequestError(429, undefined, 90))
      .mockResolvedValue(reply(owner, 'local'))
    const { result, rerender } = setup('invite')
    await waitFor(() => expect(result.current.retryAt).toBeGreaterThan(Date.now()))
    rerender({ ...owner, source: 'product' })
    await waitFor(() => expect(result.current.mode).toBe('local'))
    expect(result.current.retryAt).toBe(0)
  })
  it('ignores a late read from the previous login', async () => {
    const read = Promise.withResolvers<ReturnType<typeof reply>>()
    const next = { ...owner, contextSession: 'c'.repeat(64) }
    vi.spyOn(apiClient, 'get')
      .mockReturnValueOnce(read.promise)
      .mockResolvedValue(reply(next, 'local'))
    const { result, rerender, publish } = setup()
    publish(next)
    rerender(next)
    await waitFor(() => expect(result.current.mode).toBe('local'))
    await act(async () => {
      read.resolve(reply(owner, 'utc'))
      await read.promise
    })
    expect(result.current.mode).toBe('local')
  })
  it('reads only on the recipient surface', async () => {
    vi.spyOn(apiClient, 'get').mockResolvedValue(reply(owner, 'utc'))
    const { result } = setup('invite')
    await waitFor(() => expect(result.current.mode).toBe('utc'))
    expect(result.current.setMode).toBeUndefined()
  })
  it.each(['utc', 'local'] as const)(
    'keeps an uncertain write neutral after reading %s',
    async (mode) => {
      const get = vi
        .spyOn(apiClient, 'get')
        .mockResolvedValueOnce(reply(owner, 'local'))
        .mockResolvedValue(reply(owner, mode))
      const patch = vi.spyOn(apiClient, 'patch').mockRejectedValue(new Error('lost response'))
      const saved = vi.fn()
      const { result, client } = setup()
      await waitFor(() => expect(result.current.mode).toBe('local'))
      act(() => result.current.setMode?.('utc', saved))
      await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(client.isFetching()).toBe(0))
      await waitFor(() => expect(result.current.status).toBe('unknown'))
      expect(result.current.mode).toBe(mode)
      act(() => result.current.refresh?.())
      await waitFor(() => expect(result.current.status).toBeUndefined())
      expect(patch).toHaveBeenCalledOnce()
      expect(saved).not.toHaveBeenCalled()
    }
  )
  it.each([429, 503])('respects Retry-After on %i until the deadline', async (status) => {
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue(reply(owner, 'local'))
    const patch = vi
      .spyOn(apiClient, 'patch')
      .mockRejectedValue(new ApiRequestError(status, undefined, 60))
    const { result } = setup()
    await waitFor(() => expect(result.current.mode).toBe('local'))
    const saved = vi.fn()
    act(() => result.current.setMode?.('utc', saved))
    await waitFor(() => expect(result.current.status).toBe(status === 429 ? 'failed' : 'unknown'))
    expect(result.current.retryAt).toBe(now + 60000)
    clock.mockReturnValue(now + 59999)
    act(() => {
      window.dispatchEvent(new Event('focus'))
      result.current.refresh?.()
      result.current.setMode?.('utc', saved)
    })
    expect(patch).toHaveBeenCalledOnce()
    expect(get).toHaveBeenCalledOnce()
    clock.mockReturnValue(now + 60000)
    act(() => result.current.refresh?.())
    await waitFor(() => expect(result.current.status).toBeUndefined())
    expect(get).toHaveBeenCalledTimes(2)
    expect(patch).toHaveBeenCalledOnce()
    expect(saved).not.toHaveBeenCalled()
  })
})
