'use client'

import type { UseFormSetError } from 'react-hook-form'
import type { LoginInput } from '@amcore/shared'
import { useQueryClient } from '@tanstack/react-query'

import { apiClient } from '@/shared/api'
import { type BrowserLoginResponse, startBrowserSignIn } from '@/shared/api/auth-api'
import { useFormMutation } from '@/shared/hooks'
import { getConsolePublicApiPath } from '@/shared/lib/console-public-api-path'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'

export function useConsoleLogin(setError?: UseFormSetError<LoginInput>) {
  const router = useRouteProgressRouter()
  const queryClient = useQueryClient()

  return useFormMutation({
    retry: false,
    mutationFn: async (data: LoginInput | { passkey: true }) => {
      const base = getConsolePublicApiPath('/auth') === '/auth' ? '/auth' : '/console/auth'
      if ('passkey' in data) {
        const { passkeySignIn } = await import('@/shared/api/passkey-sign-in')
        return passkeySignIn(base, false, new AbortController().signal)
      }
      const attemptId = await startBrowserSignIn(base, {
        intent: 'sign-in',
      })
      return apiClient.post<BrowserLoginResponse>(getConsolePublicApiPath('/auth/login'), data, {
        headers: { 'x-amcore-login-attempt': attemptId },
      })
    },
    setError,
    onSuccess: (result) => {
      if ('kind' in result) queryClient.clear()
      router.push('kind' in result ? `/mfa?flow=${encodeURIComponent(result.flowBinding)}` : '/')
    },
  })
}
