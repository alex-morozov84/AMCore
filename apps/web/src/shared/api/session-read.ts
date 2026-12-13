import type { QueryClient } from '@tanstack/react-query'

import { withDeadline } from '@/shared/lib/with-deadline'

import { authApi } from './auth-api'
import { getErrorStatus } from './errors'
import { currentUserKey } from './query-session'

export function sessionReadLimited(client: QueryClient) {
  const state = client.getQueryState(currentUserKey)
  return state?.data === undefined && getErrorStatus(state?.error) === 429
}

// Keep the caller's signal connected through both transport and body consumption.
export function readSession(signal: AbortSignal, read = authApi.getMe) {
  const deadline = new AbortController()
  return withDeadline(read(AbortSignal.any([signal, deadline.signal])), 10_000, deadline)
}
