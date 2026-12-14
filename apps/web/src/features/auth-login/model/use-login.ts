'use client'

import type { UseFormSetError } from 'react-hook-form'
import type { LoginInput, MfaBrowserSignInPending } from '@amcore/shared'
import { useQueryClient } from '@tanstack/react-query'

import { authApi } from '@/shared/api'
import type { BrowserLoginResponse } from '@/shared/api/auth-api'
import { markPortalSessionChanged } from '@/shared/api/portal-session-marker'
import { publishCurrentUser } from '@/shared/api/query-session'
import { useFormMutation } from '@/shared/hooks'
import type { CredentialFormAdapter } from '@/shared/lib/credential-form-adapter'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'

export function useLogin(
  setError?: UseFormSetError<LoginInput>,
  adapter?: CredentialFormAdapter<LoginInput, MfaBrowserSignInPending>,
  passkey?: (conditional: boolean) => Promise<BrowserLoginResponse>
) {
  const router = useRouteProgressRouter()
  const queryClient = useQueryClient()
  const guardedSetError: UseFormSetError<LoginInput> | undefined = setError
    ? (...args) => {
        if (!adapter || adapter.isCurrent()) setError(...args)
      }
    : undefined

  return useFormMutation({
    mutationFn: (input: LoginInput | { conditional: boolean }) => {
      if ('conditional' in input && passkey) return passkey(input.conditional)
      if ('conditional' in input) throw new Error('Passkey sign-in is unavailable')
      return adapter ? adapter.submit(input) : authApi.login(input)
    },
    retry: false,
    setError: guardedSetError,
    onSuccess: async (response) => {
      if (adapter && !adapter.isCurrent()) return
      if ('kind' in response) {
        queryClient.clear()
        if (adapter?.onMfaRequired) return adapter.onMfaRequired(response.flowBinding)
        router.push(`/mfa?flow=${encodeURIComponent(response.flowBinding)}`)
        return
      }
      // Publish confirmed authentication into the server-state cache.
      if (!(await publishCurrentUser(queryClient, response, () => !adapter || adapter.isCurrent())))
        return
      if (adapter) return adapter.onSuccess(response)
      markPortalSessionChanged()
      // Honour the locale stored on the account, so a user whose preference is
      // Russian does not land on the English default after signing in.
      router.push('/', { locale: response.user.locale })
    },
  })
}
