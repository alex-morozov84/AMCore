import 'client-only'

export function supportsPasskeys(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.get === 'function' &&
    typeof navigator.credentials?.create === 'function'
  )
}

export function passkeyWasDismissed(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const cause = error.cause instanceof Error ? error.cause.name : error.name
  return (
    cause === 'NotAllowedError' ||
    cause === 'AbortError' ||
    ('code' in error && error.code === 'ERROR_CEREMONY_ABORTED')
  )
}

/** Keep the explicit retry available after a native prompt returns focus to the page. */
export function passkeyRetryFocus(button: HTMLButtonElement): () => void {
  const document = button.ownerDocument
  const startedWithFocus = document.activeElement === button
  return () => {
    if (
      startedWithFocus &&
      button.isConnected &&
      document.hasFocus() &&
      document.activeElement === document.body
    )
      button.focus()
  }
}
