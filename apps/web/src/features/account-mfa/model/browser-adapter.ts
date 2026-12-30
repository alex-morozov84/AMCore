import type { MfaBrowserResult, MfaBrowserView } from '@amcore/shared'

import { apiClient } from '@/shared/api/http-client'

import type { AccountMfaAdapter } from './account-mfa-controller'

export function browserMfaAdapter(base: string, requestedFlow: string): AccountMfaAdapter {
  return {
    inspect: (operationId, binding) =>
      apiClient.get<MfaBrowserView>(
        base + (operationId ? '?operationId=' + encodeURIComponent(operationId) : ''),
        { headers: { 'x-amcore-mfa-flow': binding ?? requestedFlow } }
      ),
    command: (command) => apiClient.post<MfaBrowserResult>(base, command),
  }
}

export function loginPublication(view: MfaBrowserView) {
  if (view.kind !== 'flow' || !['login', 'initial_setup'].includes(view.purpose)) return
  if (view.state === 'ready') return 'settle_login'
  if (view.state === 'completed' && view.publication === 'confirmed') return 'confirmed'
}
