import type { QueryClient } from '@tanstack/react-query'

import { captureQuerySession, isCurrentQuerySession } from '@/shared/api/query-session'
import { readSessionChange } from '@/shared/api/session-change'

import 'client-only'

/** A late reply must not clear, signal or navigate a replacement session. */
export function captureLogoutSession(client: QueryClient, expected?: string) {
  const marker = readSessionChange()
  const captured = captureQuerySession(client)
  return () => {
    if (marker !== readSessionChange()) return false
    if (captured.owner) {
      if (expected && expected !== captured.owner.contextSession) return false
      return isCurrentQuerySession(client, captured)
    }
    // A settings page can already have a binding while its first /me is pending.
    const { owner } = captureQuerySession(client)
    return !owner || owner.contextSession === expected
  }
}
