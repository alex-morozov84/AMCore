import type { MfaStepUpPending } from '@amcore/shared'
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'

import 'client-only'

export type PasskeyEdit =
  | { kind: 'add'; name: string; password: string; method: 'key' | 'password' }
  | { kind: 'rename'; id: string; name: string }
  | {
      kind: 'revoke'
      id: string
      name: string
      password: string
      endSessions: boolean
      method: 'key' | 'password'
    }
  | { kind: 'password' }

export interface PasskeyEntry {
  id: string
  name: string
  rpId: string
  createdAt: string
  lastUsedAt: string | null
}

export interface PasskeyList {
  enabled: boolean
  currentRpId: string | null
  hasPassword: boolean
  emailVerified: boolean
  limit: number
  credentials: PasskeyEntry[]
}

export interface PasskeyRegistration {
  attemptId: string
  options: PublicKeyCredentialCreationOptionsJSON
}

type Post = <Result>(action: string, input?: unknown) => Promise<Result>

export async function changePasskey(
  post: Post,
  edit: PasskeyEdit,
  registration: PasskeyRegistration | null
): Promise<PasskeyRegistration | MfaStepUpPending | null> {
  if (registration) {
    const { startRegistration } = await import('@simplewebauthn/browser')
    const response = await startRegistration({ optionsJSON: registration.options })
    await post('addVerify', { attemptId: registration.attemptId, response })
    return null
  }
  if (edit.kind === 'rename') {
    await post('rename', { id: edit.id, name: edit.name })
    return null
  }
  if (edit.kind === 'password' || edit.method === 'key') return confirmWithKey(post, edit)
  if (edit.kind === 'add') {
    return post<PasskeyRegistration | MfaStepUpPending>('addOptions', {
      name: edit.name,
      password: edit.password,
    })
  }
  return (
    (await post<MfaStepUpPending | undefined>('revoke', {
      id: edit.id,
      password: edit.password,
      endSessions: edit.endSessions,
    })) ?? null
  )
}

async function confirmWithKey(
  post: Post,
  edit: Exclude<PasskeyEdit, { kind: 'rename' }>
): Promise<PasskeyRegistration | MfaStepUpPending | null> {
  const { startAuthentication } = await import('@simplewebauthn/browser')
  const intent =
    edit.kind === 'add'
      ? { action: 'add', name: edit.name }
      : edit.kind === 'password'
        ? { action: 'password' }
        : { action: 'revoke', id: edit.id, endSessions: edit.endSessions }
  const challenge = await post<{
    attemptId: string
    options: PublicKeyCredentialRequestOptionsJSON
  }>('proofOptions', intent)
  const response = await startAuthentication({ optionsJSON: challenge.options })
  const proof = await post<
    ({ kind: 'add' } & PasskeyRegistration) | { kind: 'revoke' | 'password' } | MfaStepUpPending
  >('proofVerify', { attemptId: challenge.attemptId, response })
  return proof.kind === 'add' || proof.kind === 'proof_required' ? proof : null
}
