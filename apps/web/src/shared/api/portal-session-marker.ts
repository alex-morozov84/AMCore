import 'client-only'

const key = 'amcore.portal-session-change'
const adminKey = 'amcore.product-admin-session-change'

export function readPortalSessionMarker(): string | null | undefined {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return undefined
  }
}

// Both markers are origin-local. Path mode shares one origin and session.
export function readSessionChange(): string | undefined {
  try {
    return JSON.stringify([window.localStorage.getItem(key), window.localStorage.getItem(adminKey)])
  } catch {
    return undefined
  }
}

export function markPortalSessionChanged() {
  markSessionChanged(key)
}

export function markProductAdminSessionChanged() {
  markSessionChanged(adminKey)
}

function markSessionChanged(storageKey: string) {
  try {
    window.localStorage.setItem(storageKey, window.crypto.randomUUID())
  } catch {
    // Storage can be unavailable. A failed signal must not fail the auth action.
  }
}

export function subscribeToPortalSessionMarker(check: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === key || event.key === adminKey || event.key === null) check()
  }
  function onVisible() {
    if (!document.hidden) check()
  }
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('pageshow', onVisible)
  return () => {
    window.removeEventListener('storage', onStorage)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('pageshow', onVisible)
  }
}
