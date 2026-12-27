import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { userKeys } from '@/entities/user'
import type { RequestLogout } from '@/features/auth-logout'
import type * as SharedApi from '@/shared/api'
import { authApi } from '@/shared/api'
import {
  markPortalSessionChanged,
  readPortalSessionMarker,
} from '@/shared/api/portal-session-marker'

import { AccountMenu } from './AccountMenu'
import * as loader from './load-avatar-editor'

const push = vi.fn()
vi.mock('next-intl', () => ({
  useFormatter: () => ({ dateTime: vi.fn() }),
  useTranslations: (namespace: string) => {
    const t = (key: string) => `${namespace}.${key}`
    t.has = () => true
    return t
  },
}))
vi.mock('@/shared/lib/route-progress/use-route-progress-router', () => ({
  useRouteProgressRouter: () => ({ push }),
}))
vi.mock('@/shared/ui/route-progress-link', () => ({
  RouteProgressLink: 'a',
}))
vi.mock('@/shared/api', async (importOriginal) => ({
  ...(await importOriginal<typeof SharedApi>()),
  authApi: { getMe: vi.fn(), logout: vi.fn(), uploadAvatar: vi.fn(), deleteAvatar: vi.fn() },
}))

function renderMenu(
  user: Record<string, unknown> | null,
  logoutOptions?: NonNullable<Parameters<typeof AccountMenu>[0]>['logoutOptions'],
  options?: Parameters<typeof AccountMenu>[0]
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(userKeys.me(), { user, contextSession: 'session' })
  render(
    <QueryClientProvider client={queryClient}>
      <AccountMenu logoutOptions={logoutOptions} {...options} />
    </QueryClientProvider>
  )
  return queryClient
}

const ada = { id: 'u1', email: 'ada@example.test', name: 'Ada Lovelace', avatarUrl: null }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  vi.mocked(authApi.getMe).mockResolvedValue({ user: null } as never)
})

describe('AccountMenu', () => {
  it('renders nothing without a signed-in user', () => {
    renderMenu(null)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows a placeholder of the same footprint while the user loads', () => {
    vi.mocked(authApi.getMe).mockReturnValue(new Promise(() => {}) as never)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <AccountMenu />
      </QueryClientProvider>
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(2)
  })

  it('shows the name on the trigger and both identities in the menu', async () => {
    renderMenu(ada)
    const trigger = screen.getByRole('button', { name: /account\.menuLabel/ })
    expect(trigger).toHaveTextContent('Ada Lovelace')
    await userEvent.click(trigger)
    expect(await screen.findByText('ada@example.test')).toBeInTheDocument()
  })

  it('offers the email flow when the signed-in account has no password', async () => {
    renderMenu({ ...ada, hasPassword: false })
    await userEvent.click(screen.getByRole('button', { name: /account\.menuLabel/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'account.profile' }))
    const link = await screen.findByRole('link', { name: 'account.createPassword' })
    expect(link).toHaveAttribute('href', '/forgot-password')
  })

  it('falls back to the email when the user has no name', async () => {
    renderMenu({ ...ada, name: null })
    expect(screen.getByRole('button', { name: /account\.menuLabel/ })).toHaveTextContent(
      'ada@example.test'
    )
  })

  it('opens the profile dialog from the Profile item', async () => {
    renderMenu(ada)
    await userEvent.click(screen.getByRole('button', { name: /account\.menuLabel/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /account\.profile/ }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('account.profileTitle')
    expect(await screen.findByRole('button', { name: 'account.avatar.choose' })).toBeEnabled()
  })

  it('keeps password input and focus through an editor failure and a delayed retry', async () => {
    const first = Promise.withResolvers<Awaited<ReturnType<typeof loader.loadAvatarEditor>>>()
    const second = Promise.withResolvers<Awaited<ReturnType<typeof loader.loadAvatarEditor>>>()
    const load = vi
      .spyOn(loader, 'loadAvatarEditor')
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    renderMenu({ ...ada, hasPassword: true })
    await userEvent.click(screen.getByRole('button', { name: /account\.menuLabel/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'account.profile' }))
    await userEvent.click(await screen.findByRole('button', { name: 'account.changePassword' }))
    const field = screen.getByLabelText('account.currentPassword')
    await userEvent.type(field, '123')
    await act(async () => first.reject(new Error('Chunk unavailable')))
    expect(await screen.findByRole('alert')).toHaveTextContent('account.avatar.loadFailed')
    expect(field).toHaveFocus()
    expect(field).toHaveValue('123')
    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    await userEvent.type(field, '4')
    await act(async () => second.resolve(await import('@/features/avatar-edit')))
    expect(await screen.findByRole('button', { name: 'account.avatar.choose' })).toBeEnabled()
    expect(field).toHaveFocus()
    expect(field).toHaveValue('1234')
    expect(load).toHaveBeenCalledTimes(2)
    load.mockRestore()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('logs out from the menu and goes to the login page', async () => {
    vi.mocked(authApi.logout).mockResolvedValue(undefined as never)
    renderMenu(ada)
    await userEvent.click(screen.getByRole('button', { name: /account\.menuLabel/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /auth\.logout/ }))
    await waitFor(() => expect(authApi.logout).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'))
    expect(readPortalSessionMarker()).toEqual(expect.any(String))
  })

  it('does not mark a refused portal logout', async () => {
    vi.mocked(authApi.logout).mockRejectedValue(new Error('Refused'))
    renderMenu(ada)

    await userEvent.click(screen.getByRole('button', { name: /account\.menuLabel/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /auth\.logout/ }))

    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'))
    expect(readPortalSessionMarker()).toBeNull()
  })

  it('does not mark a confirmed staff logout', async () => {
    const submit = vi.fn().mockResolvedValue({})
    renderMenu(ada, { submit, loginHref: '/manage/login' })

    await userEvent.click(screen.getByRole('button', { name: /account\.menuLabel/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /auth\.logout/ }))

    await waitFor(() => expect(push).toHaveBeenCalledWith('/manage/login'))
    expect(submit).toHaveBeenCalledOnce()
    expect(readPortalSessionMarker()).toBeNull()
  })
})

it('replaces only the profile with a product settings link', async () => {
  renderMenu(ada, undefined, { settingsHref: '/settings' })
  await userEvent.click(screen.getByRole('button', { name: /account.menuLabel/ }))
  expect(await screen.findByRole('menuitem', { name: 'account.settings' })).toHaveAttribute(
    'href',
    '/settings'
  )
  expect(screen.queryByText('account.profile')).toBeNull()
  expect(screen.getByText('timeMode.title')).toBeVisible()
})

it.each(['confirm', 'switch', 'hide', 'marker'])(
  'checks ownership before a delayed logout: %s',
  async (action) => {
    const requestLogout = vi.fn<RequestLogout>()
    const client = renderMenu(ada, undefined, { requestLogout })
    await userEvent.click(screen.getByRole('button', { name: /account.menuLabel/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'auth.logout' }))
    expect(authApi.logout).not.toHaveBeenCalled()
    const [proceed, expected, current] = requestLogout.mock.calls[0]!
    expect(expected).toBe('session')
    if (action === 'switch')
      client.setQueryData(userKeys.me(), { user: { ...ada, id: 'other' }, contextSession: 'next' })
    if (action === 'marker') markPortalSessionChanged()
    if (action === 'hide') window.dispatchEvent(new Event('pagehide'))
    expect(current()).toBe(action === 'confirm')
    await act(async () => {
      await proceed()
      await proceed()
    })
    if (action === 'confirm')
      await waitFor(() => expect(authApi.logout).toHaveBeenCalledExactlyOnceWith('session'))
    else expect(authApi.logout).not.toHaveBeenCalled()
  }
)
