import { markSessionChanged, PORTAL_SESSION_MARKER } from './portal-session-marker'

import 'client-only'

const adminKey = 'amcore.product-admin-session-change'

// Both markers are origin-local. Path mode shares one origin and session.
export function readSessionChange(): string | undefined {
  try {
    return JSON.stringify([
      window.localStorage.getItem(PORTAL_SESSION_MARKER),
      window.localStorage.getItem(adminKey),
    ])
  } catch {
    return undefined
  }
}

export function markProductAdminSessionChanged() {
  markSessionChanged(adminKey)
}

export function subscribeToSessionChange(check: (returning?: true) => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === PORTAL_SESSION_MARKER || event.key === adminKey || event.key === null) check()
  }
  function onVisible() {
    if (!document.hidden) check(true)
  }
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('pageshow', onVisible)
  window.addEventListener('focus', onVisible)
  return () => {
    window.removeEventListener('storage', onStorage)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('pageshow', onVisible)
    window.removeEventListener('focus', onVisible)
  }
}
