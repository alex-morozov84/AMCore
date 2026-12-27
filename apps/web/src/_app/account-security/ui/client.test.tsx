import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import type { RequestLogout } from '@/features/auth-logout'
import { apiClient } from '@/shared/api/http-client'
import { currentUserKey } from '@/shared/api/query-session'

import en from '../../../../messages/en.json'

import { AccountSecurityClient } from './client'

const replace = vi.fn()
const ask = vi.fn<RequestLogout>()
vi.mock('./personal-logout', () => ({
  usePersonalLogout: () => ({ request: ask, feedback: null }),
}))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))
vi.mock('@/shared/ui/route-progress-link', () => ({ RouteProgressLink: 'a' }))
vi.mock('@/shared/lib/route-progress/use-route-progress-router', () => ({
  useRouteProgressRouter: () => ({ replace }),
}))
afterEach(() => {
  vi.restoreAllMocks()
  replace.mockClear()
  ask.mockClear()
})

it.each(['success', 'error'])(
  'keeps the new account after late security logout %s',
  async (outcome) => {
    const binding = 'a'.repeat(64)
    const client = new QueryClient()
    client.setQueryData(currentUserKey, { user: { id: 'A' }, contextSession: binding })
    vi.spyOn(apiClient, 'get').mockResolvedValue({
      kind: 'settings',
      contextSession: binding,
      accountLabel: 'First',
      protected: false,
      eligible: false,
      remainingCodes: 0,
    })
    const old = Promise.withResolvers<void>()
    const post = vi.spyOn(apiClient, 'post').mockReturnValue(old.promise)
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <QueryClientProvider client={client}>
          <AccountSecurityClient
            personal
            placement={{
              apiBase: '/auth/mfa',
              logoutPath: '/auth/logout',
              loginHref: '/login',
              completeHref: '/',
              passwordRecoveryHref: '/forgot-password',
            }}
          />
        </QueryClientProvider>
      </NextIntlClientProvider>
    )
    const account = await screen.findByText('First')
    const button = screen.getByRole('button', { name: en.accountMfa.exit })
    await userEvent.click(button)
    expect(account).toBeVisible()
    expect(post).not.toHaveBeenCalled()
    await userEvent.click(button)
    expect(ask).toHaveBeenCalledTimes(2)
    const [proceed, expected, current] = ask.mock.calls[1]!
    expect(expected).toBe(binding)
    expect(current()).toBe(true)
    act(() => {
      void proceed()
      void proceed()
    })
    expect(post).toHaveBeenCalledOnce()
    expect(account).not.toBeInTheDocument()
    expect(post).toHaveBeenCalledWith('/auth/logout', undefined, {
      headers: { 'x-amcore-context-session': binding },
    })
    const next = { user: { id: 'B' }, contextSession: 'b'.repeat(64) }
    client.setQueryData(currentUserKey, next)
    await act(async () => {
      if (outcome === 'success') old.resolve()
      else old.reject(new Error('late failure'))
      await old.promise.catch(() => undefined)
    })
    expect(client.getQueryData(currentUserKey)).toEqual(next)
    expect(screen.getByRole('button', { name: en.accountMfa.reloadSettings })).toBeEnabled()
    expect(apiClient.get).toHaveBeenCalledOnce()
    expect(screen.queryByText('First')).toBeNull()
    expect(replace).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  }
)
