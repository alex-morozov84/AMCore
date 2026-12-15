'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AuthErrorCode, type MfaProof, type MfaStepUpPending } from '@amcore/shared'
import { useMutation } from '@tanstack/react-query'

import { getErrorCode, useApiError } from '@/shared/api'
import { consoleApi } from '@/shared/api/console-api'
import { isApiError } from '@/shared/api/errors'
import { passkeyWasDismissed } from '@/shared/lib/passkey-browser'
import { toast } from '@/shared/ui/toast'

export const consolePasskeyChoice = Symbol('consolePasskeyChoice')
export type ConsoleStepUpInput = string | MfaProof | null | typeof consolePasskeyChoice

export type StepUpPhase =
  | { kind: 'closed' }
  | { kind: 'open' }
  | { kind: 'proof'; flow: MfaStepUpPending; message?: string; unknown?: boolean }
  | { kind: 'error'; message: string; terminal: boolean; invalidPassword?: boolean }

interface UseStepUpMutationOptions<TResult> {
  /** The caller's own action — e.g. a role change or a session revoke. */
  mutationFn: () => Promise<TResult>
  /** Called once the action has succeeded, including after a step-up retry. */
  onSuccess: (result: TResult) => void
  /** Return true when the caller has handled this action failure. */
  onError?: (error: unknown) => boolean
}

/**
 * Console actions retry after the session supplies the missing proofs.
 * A fresh refusal can request another proof. An unqualified repeat refusal
 * ends the attempt without silently retrying the original command.
 * The caller owns its own mutation function and success handling; the
 * step-up re-authentication call itself (always the same
 * `POST /auth/step-up`) and its generic failure messaging are not
 * caller-customized, so they live here rather than being duplicated.
 */
export function useStepUpMutation<TResult>({
  mutationFn,
  onSuccess,
  onError,
}: UseStepUpMutationOptions<TResult>) {
  const describeError = useApiError()
  const t = useTranslations('console')
  const proofWindow = useRef<number | undefined>(undefined)
  const proofFlow = useRef<MfaStepUpPending | null>(null)
  const continuation = useRef(0)
  useEffect(
    () => () => {
      continuation.current += 1
    },
    []
  )
  const [stepUp, setStepUp] = useState<StepUpPhase>({ kind: 'closed' })

  const primaryMutation = useMutation({ mutationFn, retry: false })
  const stepUpMutation = useMutation({
    mutationFn: async (input: ConsoleStepUpInput) => {
      if (input === consolePasskeyChoice) {
        const { consolePasskeyStepUp } = await import('@/shared/api/console/passkey-proof')
        return consolePasskeyStepUp(proofWindow.current)
      }
      if (typeof input === 'string')
        return proofWindow.current === undefined
          ? consoleApi.stepUp(input)
          : consoleApi.stepUp(input, proofWindow.current)
      const flow = proofFlow.current
      if (!flow) throw new Error('Source proof flow required')
      return consoleApi.stepUpProof({
        flowBinding: flow.flowBinding,
        operationId: crypto.randomUUID(),
        ...(input ? { proof: input } : {}),
      })
    },
    retry: false,
  })

  async function confirm() {
    proofFlow.current = null
    proofWindow.current = undefined
    const epoch = ++continuation.current
    try {
      const result = await primaryMutation.mutateAsync()
      if (epoch === continuation.current) onSuccess(result)
    } catch (error) {
      if (epoch !== continuation.current) return
      if (getErrorCode(error) === AuthErrorCode.STEP_UP_REQUIRED) {
        await openForMissingProof(error, epoch)
        return
      }
      if (!onError?.(error)) toast.add({ type: 'error', title: describeError(error).message })
    }
  }

  async function openForMissingProof(error: unknown, epoch: number) {
    const details = isApiError(error) ? error.body.details : undefined
    const window = details?.proofWindowSeconds
    if (typeof window === 'number' && Number.isInteger(window) && window >= 1 && window <= 600)
      proofWindow.current = window
    if (
      proofWindow.current !== undefined &&
      Array.isArray(details?.requiredProofs) &&
      details.requiredProofs.length === 1 &&
      details.requiredProofs[0] === 'second_factor'
    ) {
      try {
        const flow = await consoleApi.startStepUpProof(proofWindow.current)
        if (epoch !== continuation.current) return
        if (!flow.requiredProofs.includes('password')) {
          proofFlow.current = flow
          setStepUp({ kind: 'proof', flow, unknown: flow.requiredProofs.length === 0 })
          return
        }
      } catch (failure) {
        if (epoch === continuation.current)
          setStepUp({ kind: 'error', message: describeError(failure).message, terminal: true })
        return
      }
    }
    if (epoch === continuation.current) setStepUp({ kind: 'open' })
  }

  async function submitStepUp(input: ConsoleStepUpInput) {
    const epoch = continuation.current
    try {
      const next = await stepUpMutation.mutateAsync(input)
      if (epoch !== continuation.current) return
      if (next) {
        proofFlow.current = next
        if (next.requiredProofs.includes('password')) {
          proofFlow.current = null
          setStepUp({ kind: 'open' })
        } else setStepUp({ kind: 'proof', flow: next, unknown: next.requiredProofs.length === 0 })
        return
      }
    } catch (error) {
      if (epoch !== continuation.current) return
      if (input === consolePasskeyChoice && passkeyWasDismissed(error)) {
        setStepUp({ kind: 'error', message: t('passkeyTryAgain'), terminal: false })
        return
      }
      if (proofFlow.current && !isTerminalStepUpFailure(error)) {
        const code = getErrorCode(error)
        setStepUp({
          kind: 'proof',
          flow: proofFlow.current,
          message: describeError(error).message,
          unknown:
            code !== AuthErrorCode.MFA_INVALID_PROOF && code !== AuthErrorCode.RATE_LIMIT_EXCEEDED,
        })
      } else
        setStepUp({
          kind: 'error',
          message: describeError(error).message,
          terminal: isTerminalStepUpFailure(error),
          ...(typeof input === 'string' &&
            getErrorCode(error) === AuthErrorCode.INVALID_CREDENTIALS && { invalidPassword: true }),
        })
      return
    }
    if (epoch === continuation.current) await retryAfterStepUp(epoch)
  }

  async function retryAfterStepUp(epoch: number) {
    try {
      const result = await primaryMutation.mutateAsync()
      if (epoch !== continuation.current) return
      setStepUp({ kind: 'closed' })
      onSuccess(result)
    } catch (error) {
      if (epoch !== continuation.current) return
      // A live family can still lack a proof under this command's shorter window.
      if (getErrorCode(error) === AuthErrorCode.STEP_UP_REQUIRED) {
        if (isApiError(error) && Array.isArray(error.body.details?.requiredProofs))
          await openForMissingProof(error, epoch)
        else setStepUp({ kind: 'error', message: describeError(error).message, terminal: true })
        return
      }
      setStepUp({ kind: 'closed' })
      if (!onError?.(error)) toast.add({ type: 'error', title: describeError(error).message })
    }
  }

  return {
    confirm,
    isSubmitting: primaryMutation.isPending,
    stepUp,
    isSteppingUp: stepUpMutation.isPending,
    submitStepUp,
    closeStepUp: () => {
      continuation.current += 1
      proofFlow.current = null
      setStepUp({ kind: 'closed' })
    },
  }
}

function isTerminalStepUpFailure(error: unknown): boolean {
  const code = getErrorCode(error)
  return (
    code === AuthErrorCode.STEP_UP_REQUIRED ||
    code === AuthErrorCode.STEP_UP_METHOD_UNAVAILABLE ||
    code === AuthErrorCode.AUTH_CONTEXT_CHANGED ||
    code === AuthErrorCode.SESSION_CHANGED
  )
}
