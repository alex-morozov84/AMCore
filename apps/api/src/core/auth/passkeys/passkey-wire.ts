import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
  VerifiedAuthenticationResponse,
  VerifiedRegistrationResponse,
} from '@simplewebauthn/server'
import type { decodeClientDataJSON } from '@simplewebauthn/server/helpers'
import { z } from 'zod'

import { AuthErrorCode } from '@amcore/shared'

import { AppException } from '../../../common/exceptions/index.js'
import type { PasskeyAttempt, PasskeyCredential } from '../../../generated/prisma/client.js'

export const passkeyAlgorithms = [-7, -257]
const encoded = (max: number): z.ZodString =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/)
const clientDataJSON = encoded(4096)
const credentialId = encoded(1364)
const transports = z.enum(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb'])
const common = {
  id: credentialId,
  rawId: credentialId,
  type: z.literal('public-key'),
  clientExtensionResults: z.object({}),
}
const authentication = z.object({
  ...common,
  response: z.object({
    clientDataJSON,
    authenticatorData: encoded(4096),
    signature: encoded(2048),
    userHandle: encoded(86).optional(),
  }),
})
const registration = z.object({
  ...common,
  response: z.object({
    clientDataJSON,
    attestationObject: encoded(8192),
    transports: z.array(transports).max(8).optional(),
  }),
})

export const verifyPasskeyLoginSchema = z
  .object({
    attemptId: z.uuid(),
    response: authentication,
  })
  .strict()

export const verifyPasskeyRegistrationSchema = z
  .object({
    attemptId: z.uuid(),
    response: registration,
  })
  .strict()

export function rejectedPasskey(): AppException {
  return new AppException('Passkey proof failed', 401, AuthErrorCode.INVALID_CREDENTIALS)
}

export function changedPasskey(): AppException {
  return new AppException('Passkey context changed', 409, AuthErrorCode.AUTH_CONTEXT_CHANGED)
}

function validateClient(
  response: AuthenticationResponseJSON | RegistrationResponseJSON,
  decode: typeof decodeClientDataJSON
): void {
  if (
    response.id !== response.rawId ||
    Buffer.from(response.id, 'base64url').toString('base64url') !== response.id
  )
    throw rejectedPasskey()
  const client = decode(response.response.clientDataJSON)
  if (client.crossOrigin === true || 'topOrigin' in client) throw rejectedPasskey()
}

export async function verifyPasskeyAssertion(
  attempt: PasskeyAttempt,
  credential: PasskeyCredential,
  response: AuthenticationResponseJSON
): Promise<VerifiedAuthenticationResponse['authenticationInfo']> {
  try {
    const { decodeClientDataJSON: decode } = await import('@simplewebauthn/server/helpers')
    const { verifyAuthenticationResponse } = await import('@simplewebauthn/server')
    validateClient(response, decode)
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: attempt.challenge,
      expectedOrigin: attempt.origin,
      expectedRPID: attempt.rpId,
      requireUserVerification: true,
      credential: {
        id: credential.credentialId,
        publicKey: new Uint8Array(credential.publicKey),
        counter: Number(credential.counter),
      },
    })
    if (
      result.verified &&
      (result.authenticationInfo.credentialDeviceType === 'multiDevice') ===
        credential.backupEligible
    )
      return result.authenticationInfo
  } catch {
    // The response can contain identifying properties. Keep parse and verification errors private.
  }
  throw rejectedPasskey()
}

export async function verifyPasskeyAttestation(
  attempt: PasskeyAttempt,
  response: RegistrationResponseJSON
): Promise<NonNullable<VerifiedRegistrationResponse['registrationInfo']>> {
  try {
    const {
      decodeAttestationObject,
      decodeClientDataJSON: decode,
      isoBase64URL,
    } = await import('@simplewebauthn/server/helpers')
    const { verifyRegistrationResponse } = await import('@simplewebauthn/server')
    validateClient(response, decode)
    const object = decodeAttestationObject(
      isoBase64URL.toBuffer(response.response.attestationObject)
    )
    if (object.get('fmt') !== 'none') throw rejectedPasskey()
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: attempt.challenge,
      expectedOrigin: attempt.origin,
      expectedRPID: attempt.rpId,
      requireUserVerification: true,
      requireUserPresence: true,
      supportedAlgorithmIDs: passkeyAlgorithms,
    })
    if (result.verified && result.registrationInfo.credential.id === response.id)
      return result.registrationInfo
  } catch {
    // Return a stable error without exposing the attestation or authenticator data.
  }
  throw rejectedPasskey()
}
