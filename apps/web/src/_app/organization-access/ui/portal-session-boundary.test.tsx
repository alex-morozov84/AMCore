import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { authApi } from '@/shared/api'
import { markPortalSessionChanged } from '@/shared/api/portal-session-marker'
import { currentUserKey, type UserEnvelope } from '@/shared/api/query-session'

import en from '../../../../messages/en.json'

import { PortalSessionBoundary } from './portal-session-boundary'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('@/shared/lib/route-progress/use-route-progress-router', () => ({
  useRouteProgressRouter: () => router,
}))
vi.mock('@/shared/api', () => ({ authApi: { getMe: vi.fn() } }))

function owner(id: string) {
  return { user: { id }, contextSession: `session-${id}` } as UserEnvelope
}

function Account() {
  const client = useQueryClient()
  return <p>{client.getQueryData<UserEnvelope>(currentUserKey)?.user?.id}</p>
}

function showPortal(client: QueryClient) {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <QueryClientProvider client={client}>
        <PortalSessionBoundary>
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
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(owner('Account B'))

  showPortal(client)
  expect(screen.getByText('Account A')).toBeVisible()

  act(signalAnotherTab)
  expect(screen.queryByText('Account A')).toBeNull()
  await waitFor(() => expect(authApi.getMe).toHaveBeenCalledTimes(1))

  act(signalAnotherTab)
  expect(await screen.findByText('Account B')).toBeVisible()
  await act(async () => slow.resolve(owner('Account A')))

  expect(screen.queryByText('Account A')).toBeNull()
  expect(client.getQueryData(currentUserKey)).toEqual(owner('Account B'))
  expect(router.refresh).toHaveBeenCalledTimes(1)
})
