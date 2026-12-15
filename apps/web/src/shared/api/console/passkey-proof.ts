import type { MfaStepUpPending } from '@amcore/shared'
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser'

import { getConsolePublicApiPath } from '@/shared/lib/console-public-api-path'

import { apiClient } from '../http-client'

import 'client-only'

export async function consolePasskeyStepUp(proofWindowSeconds?: number) {
  const { startAuthentication } = await import('@simplewebauthn/browser')
  const { contextSession } = await apiClient.get<{ contextSession: string }>(
    getConsolePublicApiPath('/auth/mfa')
  )
  const headers = { 'x-amcore-context-session': contextSession }
  const route = getConsolePublicApiPath('/auth/passkeys')
  const options = await apiClient.post<{
    attemptId: string
    options: PublicKeyCredentialRequestOptionsJSON
  }>(route, { action: 'proofOptions', input: { action: 'reauthenticate' } }, { headers })
  const response = await startAuthentication({ optionsJSON: options.options })
  return apiClient
    .post<MfaStepUpPending | { kind: 'reauthenticate' }>(
      route,
      {
        action: 'proofVerify',
        input: { attemptId: options.attemptId, response },
        proofWindowSeconds,
      },
      { headers }
    )
    .then((result) => ('flowBinding' in result ? result : undefined))
}
