import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

import { authApi } from '@/shared/api'
import { readPortalSessionMarker } from '@/shared/api/portal-session-marker'

import { useLogin } from './use-login'

vi.mock('@/shared/api', () => ({ authApi: { login: vi.fn() } }))
vi.mock('@/shared/lib/route-progress/use-route-progress-router', () => ({
  useRouteProgressRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/shared/hooks', async () => {
  const { useMutation } = await import('@tanstack/react-query')
  return { useFormMutation: useMutation }
})

const credentials = { email: 'demo@example.test', password: 'Test1234Secure' }
const confirmed = { user: { id: 'B', locale: 'en' }, contextSession: 'session-b' } as Extract<
  Awaited<ReturnType<typeof authApi.login>>,
  { user: unknown }
>

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient()
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => {
  localStorage.clear()
  vi.resetAllMocks()
})

it('marks a confirmed portal login', async () => {
  vi.mocked(authApi.login).mockResolvedValue(confirmed)
  const { result } = renderHook(() => useLogin(), { wrapper })
  act(() => result.current.mutate(credentials))
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  expect(readPortalSessionMarker()).toEqual(expect.any(String))
})

it('does not mark a refused login or a pending MFA flow', async () => {
  vi.mocked(authApi.login)
    .mockRejectedValueOnce(new Error('Refused'))
    .mockResolvedValueOnce({ kind: 'mfa', flowBinding: 'pending' })
  const { result } = renderHook(() => useLogin(), { wrapper })

  act(() => result.current.mutate(credentials))
  await waitFor(() => expect(result.current.isError).toBe(true))
  expect(readPortalSessionMarker()).toBeNull()

  act(() => result.current.mutate(credentials))
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  expect(readPortalSessionMarker()).toBeNull()
})

it('does not mark a login handled by a staff adapter', async () => {
  const onSuccess = vi.fn()
  const { result } = renderHook(
    () => useLogin(undefined, { submit: async () => confirmed, isCurrent: () => true, onSuccess }),
    { wrapper }
  )

  act(() => result.current.mutate(credentials))
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(confirmed))
  expect(readPortalSessionMarker()).toBeNull()
})
