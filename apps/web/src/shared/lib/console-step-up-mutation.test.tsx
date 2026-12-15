import type { ReactNode } from 'react'
import { AuthErrorCode } from '@amcore/shared'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/shared/api', () => ({
  getErrorCode: (error: { code?: string }) => error.code ?? getErrorCode(error),
  useApiError: () => () => ({ message: 'Safe error' }),
}))
vi.mock('@/shared/api/console-api', () => ({
  consoleApi: { stepUp: vi.fn(), stepUpProof: vi.fn(), startStepUpProof: vi.fn() },
}))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/shared/ui/toast', () => ({ toast: { add: vi.fn() } }))
import { consoleApi } from '@/shared/api/console-api'
import { getErrorCode } from '@/shared/api/errors'
import { ApiRequestError } from '@/shared/api/http-client'

import { useStepUpMutation } from './console-step-up-mutation'

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>
  )
}
function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
const stale = { code: AuthErrorCode.STEP_UP_REQUIRED }
beforeEach(() => vi.resetAllMocks())

describe('cancelled privileged continuation', () => {
  it('does not resume a send when a password response arrives after closing', async () => {
    const password = deferred()
    vi.mocked(consoleApi.stepUp).mockReturnValue(
      password.promise as ReturnType<typeof consoleApi.stepUp>
    )
    const mutationFn = vi.fn().mockRejectedValueOnce(stale).mockResolvedValue('sent')
    const onSuccess = vi.fn()
    const view = renderHook(() => useStepUpMutation({ mutationFn, onSuccess }), { wrapper })
    await act(async () => {
      await view.result.current.confirm()
    })
    expect(view.result.current.stepUp.kind).toBe('open')
    let pending!: Promise<void>
    act(() => {
      pending = view.result.current.submitStepUp('<fake-password>')
    })
    await waitFor(() => expect(consoleApi.stepUp).toHaveBeenCalledTimes(1))
    act(() => view.result.current.closeStepUp())
    await act(async () => {
      password.resolve()
      await pending
    })
    expect(mutationFn).toHaveBeenCalledTimes(1)
    expect(onSuccess).not.toHaveBeenCalled()
    expect(view.result.current.stepUp.kind).toBe('closed')
  })

  it('does not reopen a closed password dialog after a late freshness refusal', async () => {
    const request = deferred()
    const mutationFn = vi.fn(async () => {
      await request.promise
      throw stale
    })
    const view = renderHook(() => useStepUpMutation({ mutationFn, onSuccess: vi.fn() }), {
      wrapper,
    })
    let pending!: Promise<void>
    act(() => {
      pending = view.result.current.confirm()
    })
    await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1))
    act(() => view.result.current.closeStepUp())
    await act(async () => {
      request.resolve()
      await pending
    })
    expect(view.result.current.stepUp.kind).toBe('closed')
  })
})

describe('MFA source continuation', () => {
  const flow = {
    kind: 'proof_required' as const,
    flowBinding: '11111111-1111-4111-8111-111111111111',
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    requiredProofs: ['second_factor' as const],
  }
  it('restarts after a lost start and retries the sensitive action only after MFA', async () => {
    vi.mocked(consoleApi.stepUp)
      .mockRejectedValueOnce(new TypeError('lost start response'))
      .mockResolvedValueOnce(flow)
    vi.mocked(consoleApi.stepUpProof).mockResolvedValue(undefined)
    const mutationFn = vi.fn().mockRejectedValueOnce(stale).mockResolvedValue('sent')
    const view = renderHook(() => useStepUpMutation({ mutationFn, onSuccess: vi.fn() }), {
      wrapper,
    })
    await act(async () => {
      await view.result.current.confirm()
    })
    await act(async () => {
      await view.result.current.submitStepUp('<fake-password>')
    })
    expect(view.result.current.stepUp).toMatchObject({ kind: 'error', terminal: false })
    expect(mutationFn).toHaveBeenCalledTimes(1)
    expect(consoleApi.stepUpProof).not.toHaveBeenCalled()
    await act(async () => {
      await view.result.current.submitStepUp('<fake-password>')
    })
    expect(consoleApi.stepUp).toHaveBeenCalledTimes(2)
    expect(view.result.current.stepUp.kind).toBe('proof')
    expect(mutationFn).toHaveBeenCalledTimes(1)
    await act(async () => {
      await view.result.current.submitStepUp({ method: 'totp', code: '123456' })
    })
    expect(consoleApi.stepUpProof).toHaveBeenCalledWith(
      expect.objectContaining({
        flowBinding: flow.flowBinding,
        proof: { method: 'totp', code: '123456' },
      })
    )
    expect(mutationFn).toHaveBeenCalledTimes(2)
    expect(view.result.current.stepUp.kind).toBe('closed')
  })
  it('requests only the missing factor within the command window before retrying', async () => {
    vi.mocked(consoleApi.startStepUpProof).mockResolvedValue(flow)
    vi.mocked(consoleApi.stepUpProof).mockResolvedValue(undefined)
    const refusal = new ApiRequestError(403, {
      statusCode: 403,
      message: 'Fresh proof required',
      errorCode: AuthErrorCode.STEP_UP_REQUIRED,
      timestamp: new Date().toISOString(),
      path: '/admin/users/example',
      method: 'PATCH',
      details: { proofWindowSeconds: 120, requiredProofs: ['second_factor'] },
    })
    const mutationFn = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue('sent')
    const onSuccess = vi.fn()
    const view = renderHook(() => useStepUpMutation({ mutationFn, onSuccess }), { wrapper })

    await act(() => view.result.current.confirm())
    expect(view.result.current.stepUp.kind).toBe('proof')
    expect(consoleApi.startStepUpProof).toHaveBeenCalledWith(120)
    expect(consoleApi.stepUp).not.toHaveBeenCalled()
    expect(mutationFn).toHaveBeenCalledTimes(1)

    await act(() => view.result.current.submitStepUp({ method: 'totp', code: '123456' }))
    expect(mutationFn).toHaveBeenCalledTimes(2)
    expect(onSuccess).toHaveBeenCalledWith('sent')
  })

  it('checks an unknown result without resending a consumed code', async () => {
    vi.mocked(consoleApi.stepUp).mockResolvedValue(flow)
    vi.mocked(consoleApi.stepUpProof)
      .mockRejectedValueOnce(new TypeError('lost response'))
      .mockResolvedValueOnce(undefined)
    const mutationFn = vi.fn().mockRejectedValueOnce(stale).mockResolvedValue('sent')
    const view = renderHook(() => useStepUpMutation({ mutationFn, onSuccess: vi.fn() }), {
      wrapper,
    })
    await act(async () => {
      await view.result.current.confirm()
    })
    await act(async () => {
      await view.result.current.submitStepUp('<fake-password>')
    })
    await act(async () => {
      await view.result.current.submitStepUp({ method: 'recovery_code', code: 'f'.repeat(32) })
    })
    expect(view.result.current.stepUp).toMatchObject({ kind: 'proof', unknown: true })
    expect(mutationFn).toHaveBeenCalledTimes(1)
    await act(async () => {
      await view.result.current.submitStepUp(null)
    })
    expect(vi.mocked(consoleApi.stepUpProof).mock.calls[1][0]).not.toHaveProperty('proof')
    expect(mutationFn).toHaveBeenCalledTimes(2)
  })
  it('ignores factor completion after the owner cancels the dialog', async () => {
    const result = deferred()
    vi.mocked(consoleApi.stepUp).mockResolvedValue(flow)
    vi.mocked(consoleApi.stepUpProof).mockReturnValue(result.promise)
    const mutationFn = vi.fn().mockRejectedValueOnce(stale).mockResolvedValue('sent')
    const view = renderHook(() => useStepUpMutation({ mutationFn, onSuccess: vi.fn() }), {
      wrapper,
    })
    await act(async () => {
      await view.result.current.confirm()
    })
    await act(async () => {
      await view.result.current.submitStepUp('<fake-password>')
    })
    let pending!: Promise<void>
    act(() => {
      pending = view.result.current.submitStepUp({ method: 'totp', code: '123456' })
    })
    await waitFor(() => expect(consoleApi.stepUpProof).toHaveBeenCalledTimes(1))
    act(() => view.result.current.closeStepUp())
    await act(async () => {
      result.resolve()
      await pending
    })
    expect(mutationFn).toHaveBeenCalledTimes(1)
    expect(view.result.current.stepUp.kind).toBe('closed')
  })
})
