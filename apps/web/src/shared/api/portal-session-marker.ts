import 'client-only'

const key = 'amcore.portal-session-change'

export function readPortalSessionMarker(): string | null | undefined {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return undefined
  }
}

export function markPortalSessionChanged() {
  try {
    window.localStorage.setItem(key, window.crypto.randomUUID())
  } catch {
    // Storage can be unavailable. A failed signal must not fail the auth action.
  }
}

export function subscribeToPortalSessionMarker(check: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === key || event.key === null) check()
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
