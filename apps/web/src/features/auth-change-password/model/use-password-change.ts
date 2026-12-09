import { useRef, useState } from 'react'
import type { UseFormReturn } from 'react-hook-form'
import type { ChangePasswordInput } from '@amcore/shared'
import { useQueryClient } from '@tanstack/react-query'

import { ApiNetworkError, ApiRequestError } from '@/shared/api'
import { type AuthActionBase, authActions } from '@/shared/api/auth-api'
import {
  markPortalSessionChanged,
  readPortalSessionMarker,
} from '@/shared/api/portal-session-marker'
import {
  captureQuerySession,
  isCurrentQuerySession,
  publishCurrentUser,
} from '@/shared/api/query-session'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'

export function usePasswordChange(
  form: UseFormReturn<ChangePasswordInput>,
  actionBase: AuthActionBase,
  contextSession: string,
  loginHref: string,
  invalidPasswordMessage: string
) {
  const client = useQueryClient()
  const router = useRouteProgressRouter()
  const [error, setError] = useState<unknown>(null)
  const submitting = useRef(false)
  const unknown =
    error instanceof ApiNetworkError || (error instanceof ApiRequestError && error.status >= 500)

  async function submit(input: ChangePasswordInput) {
    if (submitting.current || unknown) return
    const captured = captureQuerySession(client)
    if (captured.owner?.contextSession !== contextSession) return
    const marker = readPortalSessionMarker()
    const isCurrent = () =>
      isCurrentQuerySession(client, captured) && marker === readPortalSessionMarker()
    submitting.current = true
    setError(null)
    try {
      await authActions(actionBase).changePassword(input, contextSession)
    } catch (failure) {
      if (!isCurrent()) return
      if (failure instanceof ApiRequestError && failure.body?.errorCode === 'INVALID_CREDENTIALS') {
        form.setError('currentPassword', { message: invalidPasswordMessage }, { shouldFocus: true })
      } else {
        setError(failure)
      }
      return
    } finally {
      submitting.current = false
    }
    if (!isCurrent()) return
    form.reset()
    if (!(await publishCurrentUser(client, { user: null }, isCurrent))) return
    if (actionBase === '/auth') markPortalSessionChanged()
    router.replace(`${loginHref}?passwordChanged=1`)
  }

  return { submit, error, unknown }
}
