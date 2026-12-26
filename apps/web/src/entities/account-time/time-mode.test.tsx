import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { apiClient, ApiRequestError } from '@/shared/api/http-client'
import { currentUserKey, type QueryOwner } from '@/shared/api/query-session'

import { useTimePreference } from './time-mode'

const owner = { userId: 'one', contextSession: 'a'.repeat(64) }
function reply(who: QueryOwner, mode: 'utc' | 'local') {
  return { binding: who.contextSession, data: { mode } }
}
function setup(source: 'invite' | 'product' = 'product') {
  const client = new QueryClient()
  function publish(who: QueryOwner) {
    client.setQueryData(currentUserKey, {
      user: { id: who.userId },
      contextSession: who.contextSession,
    })
  }
  publish(owner)
  const hook = renderHook((who: QueryOwner) => useTimePreference(who, source), {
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
