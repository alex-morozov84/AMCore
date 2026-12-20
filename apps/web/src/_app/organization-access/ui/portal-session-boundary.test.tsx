import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

import { authApi } from '@/shared/api'
import { ApiRequestError } from '@/shared/api/http-client'
import { markPortalSessionChanged } from '@/shared/api/portal-session-marker'
import { currentUserKey, type UserEnvelope } from '@/shared/api/query-session'
import { SessionBanner } from '@/widgets/account-menu'

import en from '../../../../messages/en.json'

import { PortalSessionBoundary } from './portal-session-boundary'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('@/shared/lib/route-progress/use-route-progress-router', () => ({
  useRouteProgressRouter: () => router,
}))
vi.mock('@/i18n/navigation', () => ({}))
vi.mock('@/shared/api', async () => ({
  ApiRequestError: (await import('@/shared/api/http-client')).ApiRequestError,
  authApi: { getMe: vi.fn() },
}))

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
})

function owner(id: string) {
  return { user: { id }, contextSession: `session-${id}` } as UserEnvelope
}

function Account() {
  const client = useQueryClient()
  return <p>{client.getQueryData<UserEnvelope>(currentUserKey)?.user?.id}</p>
}

function showPortal(client: QueryClient, withBanner = false) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <QueryClientProvider client={client}>
        <PortalSessionBoundary>
          {withBanner && <SessionBanner />}
          <p>Protected screen</p>
          <Account />
        </PortalSessionBoundary>
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
}

function signalAnotherTab() {
  markPortalSessionChanged()
  window.dispatchEvent(new StorageEvent('storage'))
}

it('hides the old owner while checking and ignores a late owner after the newer check', async () => {
  const client = new QueryClient()
  client.setQueryData(currentUserKey, owner('Account A'))
  const slow = Promise.withResolvers<UserEnvelope>()
  vi.mocked(authApi.getMe)
    .mockResolvedValueOnce(owner('Account A'))
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(owner('Account B'))

  showPortal(client)
  expect(await screen.findByText('Account A')).toBeVisible()

  act(signalAnotherTab)
  expect(screen.queryByText('Account A')).toBeNull()
  await waitFor(() => expect(authApi.getMe).toHaveBeenCalledTimes(2))

  act(signalAnotherTab)
  expect(await screen.findByText('Account B')).toBeVisible()
  await act(async () => slow.resolve(owner('Account A')))

  expect(screen.queryByText('Account A')).toBeNull()
  expect(client.getQueryData(currentUserKey)).toEqual(owner('Account B'))
  expect(router.refresh).toHaveBeenCalledTimes(2)
})

it('clears private query data after the current profile returns 401 without clearing a local draft', async () => {
  const client = new QueryClient()
  client.setQueryData(currentUserKey, owner('Account A'))
  vi.mocked(authApi.getMe).mockResolvedValueOnce(owner('Account A'))
  showPortal(client, true)
  expect(await screen.findByText('Account A')).toBeVisible()
  const privateKey = ['personal', 'session-Account A', 'Account A', 'fixture']
  client.setQueryData(privateKey, { owned: true })
  localStorage.setItem('test-account-a-draft', 'saved')
  vi.mocked(authApi.getMe).mockRejectedValueOnce(new ApiRequestError(401, undefined))
  await act(() => client.invalidateQueries({ queryKey: currentUserKey }))
  expect(router.replace).toHaveBeenCalledWith('/login')
  expect(screen.queryByText('Protected screen')).toBeNull()
  expect(client.getQueryData(privateKey)).toBeUndefined()
  expect(localStorage.getItem('test-account-a-draft')).toBe('saved')
})

it('checks the same profile when the open page returns after the session expires', async () => {
  const client = new QueryClient()
  vi.mocked(authApi.getMe)
    .mockResolvedValueOnce(owner('Account A'))
    .mockRejectedValueOnce(new ApiRequestError(401, undefined))
  showPortal(client, true)
  await waitFor(() => expect(client.getQueryData(currentUserKey)).toEqual(owner('Account A')))

  act(() => window.dispatchEvent(new Event('focus')))

  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'))
  expect(authApi.getMe).toHaveBeenCalledTimes(2)
  expect(screen.queryByText('Protected screen')).toBeNull()
})

it('confirms an existing owner when the marker changed before subscription', async () => {
  const client = new QueryClient()
  client.setQueryData(currentUserKey, owner('Account A'))
  markPortalSessionChanged()
  const check = Promise.withResolvers<UserEnvelope>()
  vi.mocked(authApi.getMe).mockReturnValueOnce(check.promise)

  showPortal(client)
  expect(screen.queryByText('Account A')).toBeNull()
  await waitFor(() => expect(client.getQueryData(currentUserKey)).toEqual({ user: null }))
  await act(async () => check.resolve(owner('Account B')))
  expect(await screen.findByText('Account B')).toBeVisible()
})

it('cancels the rate-limited confirmation when another session takes over', async () => {
  const client = new QueryClient()
  client.setQueryData(currentUserKey, owner('Account A'))
  vi.mocked(authApi.getMe)
    .mockResolvedValueOnce(owner('Account A'))
    .mockRejectedValueOnce(new ApiRequestError(429, undefined, 60))
    .mockResolvedValueOnce(owner('Account B'))

  showPortal(client)
  expect(await screen.findByText('Account A')).toBeVisible()
  act(signalAnotherTab)
  expect(await screen.findByRole('button', { name: en.common.retry })).toBeDisabled()
  expect(screen.queryByText('Account A')).toBeNull()

  act(signalAnotherTab)
  expect(await screen.findByText('Account B')).toBeVisible()
  expect(client.getQueryData(currentUserKey)).toEqual(owner('Account B'))
  expect(authApi.getMe).toHaveBeenCalledTimes(3)
})

it('retains the confirmation cooldown across remount and visibility checks', async () => {
  const client = new QueryClient()
  client.setQueryData(currentUserKey, owner('Account A'))
  const storage = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Storage unavailable')
  })
  vi.mocked(authApi.getMe).mockRejectedValue(new ApiRequestError(429, undefined, 60))

  try {
    const first = showPortal(client, true)
    expect(await screen.findByRole('button', { name: en.common.retry })).toBeDisabled()
    first.unmount()
    const second = showPortal(client, true)
    expect(await screen.findByRole('button', { name: en.common.retry })).toBeDisabled()
    second.unmount()
    showPortal(client, true)
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(await screen.findByRole('button', { name: en.common.retry })).toBeDisabled()
    expect(screen.queryByText('Account A')).toBeNull()
    await act(async () => {})
    expect(authApi.getMe).toHaveBeenCalledOnce()
  } finally {
    storage.mockRestore()
  }
})

it('blocks repeat reads after an initial Query 429 when storage is unavailable', async () => {
  const client = new QueryClient()
  const storage = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Storage unavailable')
  })
  vi.mocked(authApi.getMe).mockRejectedValue(new ApiRequestError(429, undefined, 60))

  try {
    showPortal(client, true)
    expect(await screen.findByRole('button', { name: en.common.retry })).toBeDisabled()
    expect(screen.getByText('Protected screen')).toBeVisible()
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    act(() => window.dispatchEvent(new Event('pageshow')))
    expect(screen.queryByText('Protected screen')).toBeNull()
    await act(async () => {})
    expect(authApi.getMe).toHaveBeenCalledOnce()
  } finally {
    storage.mockRestore()
  }
})

it.each([5, 6])('retains the original deadline and a usable retry after %ss', async (seconds) => {
  vi.useFakeTimers()
  const client = new QueryClient()
  const storage = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Storage unavailable')
  })
  vi.mocked(authApi.getMe)
    .mockRejectedValueOnce(new ApiRequestError(429, undefined, seconds))
    .mockResolvedValueOnce(owner('Account B'))

  try {
    const first = showPortal(client, true)
    await act(() => vi.advanceTimersByTimeAsync(10))
    await act(() => vi.advanceTimersByTimeAsync(10))
    expect(authApi.getMe).toHaveBeenCalledOnce()
    await act(() => vi.advanceTimersByTimeAsync(2000))
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    if (seconds === 5) {
      first.unmount()
      showPortal(client, true)
      await act(() => vi.advanceTimersByTimeAsync(3000))
    } else {
      await act(() => vi.advanceTimersByTimeAsync(306_000))
      expect(client.getQueryState(currentUserKey)).toBeUndefined()
      const button = screen.getByRole('button', { name: en.common.retry })
      expect(button).toBeEnabled()
      act(() => button.click())
    }
    await act(async () => {})
    expect(authApi.getMe).toHaveBeenCalledTimes(2)
  } finally {
    storage.mockRestore()
    vi.useRealTimers()
  }
})
