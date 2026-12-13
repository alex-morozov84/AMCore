import 'client-only'

export const PORTAL_SESSION_MARKER = 'amcore.portal-session-change'

export function readPortalSessionMarker(): string | null | undefined {
  try {
    return window.localStorage.getItem(PORTAL_SESSION_MARKER)
  } catch {
    return undefined
  }
}

export function markPortalSessionChanged() {
  markSessionChanged(PORTAL_SESSION_MARKER)
}

export function markSessionChanged(storageKey: string) {
  try {
    window.localStorage.setItem(storageKey, window.crypto.randomUUID())
  } catch {
    // Storage can be unavailable. A failed signal must not fail the auth action.
  }
}
