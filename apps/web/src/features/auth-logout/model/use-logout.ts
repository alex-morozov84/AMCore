'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'

import { authApi } from '@/shared/api'
import { markPortalSessionChanged } from '@/shared/api/portal-session-marker'
import { currentUserKey } from '@/shared/api/query-session'
import { markProductAdminSessionChanged } from '@/shared/api/session-change'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'
import { endSessionWait } from '@/shared/lib/session-wait'

import { captureLogoutSession } from './logout-session'

export function useLogout(options?: {
  submit(contextSession?: string): Promise<unknown>
  loginHref: string
}) {
  const router = useRouteProgressRouter()
  const queryClient = useQueryClient()

  return useMutation({
    onMutate: async (expected) => {
      const current = captureLogoutSession(queryClient, expected)
      if (!current()) throw new Error('Logout session changed')
      endSessionWait(queryClient)
      await queryClient.cancelQueries({ queryKey: currentUserKey, exact: true })
      if (!current()) throw new Error('Logout session changed')
      return current
    },
    mutationFn: (contextSession: string | undefined) =>
      options ? options.submit(contextSession) : authApi.logout(contextSession),
    onSettled: (_data, error, _expected, current) => {
      if (!current?.()) return
      if (!error) {
        if (options) markProductAdminSessionChanged()
        else markPortalSessionChanged()
      }
      queryClient.clear()
      router.push(options?.loginHref ?? '/login')
    },
  })
}
