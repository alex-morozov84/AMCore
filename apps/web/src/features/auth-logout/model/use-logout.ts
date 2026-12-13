'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'

import { authApi } from '@/shared/api'
import { markPortalSessionChanged } from '@/shared/api/portal-session-marker'
import { currentUserKey } from '@/shared/api/query-session'
import { markProductAdminSessionChanged } from '@/shared/api/session-change'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'
import { endSessionWait } from '@/shared/lib/session-wait'

export function useLogout(options?: {
  submit(contextSession?: string): Promise<unknown>
  loginHref: string
}) {
  const router = useRouteProgressRouter()
  const queryClient = useQueryClient()

  return useMutation({
    onMutate: () => {
      endSessionWait(queryClient)
      return queryClient.cancelQueries({ queryKey: currentUserKey, exact: true })
    },
    mutationFn: (contextSession: string | undefined) =>
      options ? options.submit(contextSession) : authApi.logout(contextSession),
    onSuccess: () => {
      // Clears the cached current-user query along with everything else —
      // the next `useCurrentUser()` mount re-fetches and correctly sees no
      // session, rather than serving stale cached user data.
      if (options) markProductAdminSessionChanged()
      else markPortalSessionChanged()
      queryClient.clear()
      router.push(options?.loginHref ?? '/login')
    },
    onError: () => {
      // Even on error, clear local state
      queryClient.clear()
      router.push(options?.loginHref ?? '/login')
    },
  })
}
