import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser'

import {
  type AuthActionBase,
  type BrowserLoginResponse,
  type BrowserSignInEntry,
  startBrowserSignIn,
} from '@/shared/api/auth-api'
import { apiClient } from '@/shared/api/http-client'

import 'client-only'

export type PasskeyAuthBase = AuthActionBase | '/console/auth'

export async function passkeySignIn(
  base: PasskeyAuthBase,
  conditional: boolean,
  signal: AbortSignal,
  entry?: BrowserSignInEntry
): Promise<BrowserLoginResponse> {
  const { startAuthentication, WebAuthnAbortService } = await import('@simplewebauthn/browser')
  signal.throwIfAborted()
  const cancel = () => WebAuthnAbortService.cancelCeremony()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const attemptId = await startBrowserSignIn(
      base,
      conditional ? undefined : (entry ?? { entryId: crypto.randomUUID() }),
      signal
    )
    const headers = { 'x-amcore-login-attempt': attemptId }
    const challenge = await apiClient.post<{
      attemptId: string
      options: PublicKeyCredentialRequestOptionsJSON
    }>(`${base}/passkeys`, { action: 'loginOptions' }, { headers, signal })
    signal.throwIfAborted()
    const response = await startAuthentication({
      optionsJSON: challenge.options,
      useBrowserAutofill: conditional,
    })
    signal.throwIfAborted()
    return await apiClient.post<BrowserLoginResponse>(
      `${base}/passkeys`,
      {
        action: 'loginVerify',
        input: { attemptId: challenge.attemptId, response },
      },
      { headers, signal }
    )
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}
