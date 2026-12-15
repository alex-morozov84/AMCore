import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'

import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server'
import { isoCBOR } from '@simplewebauthn/server/helpers'

interface VirtualPasskey {
  id: string
  publicKey: Buffer<ArrayBuffer>
  registration(challenge: string): RegistrationResponseJSON
  assertion(
    challenge: string,
    userHandle: string,
    flags: number,
    counter?: number
  ): AuthenticationResponseJSON
}

/** Resident WebAuthn fixture. The assertion uses the generated private key and the supplied origin. */
export function virtualPasskey(origin: string): VirtualPasskey {
  const relyingPartyHash = createHash('sha256').update(new URL(origin).hostname).digest()
  const credentialId = randomBytes(32)
  const id = credentialId.toString('base64url')
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = publicKey.export({ format: 'jwk' })
  const cose = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x!, 'base64url')],
      [-3, Buffer.from(jwk.y!, 'base64url')],
    ])
  )
  const common = { id, rawId: id, type: 'public-key' as const, clientExtensionResults: {} }
  const client = (type: string, challenge: string): Buffer =>
    Buffer.from(
      JSON.stringify({
        type,
        origin,
        challenge,
        crossOrigin: false,
      })
    )

  return {
    id,
    publicKey: Buffer.from(cose),
    registration(challenge: string) {
      const authData = Buffer.concat([
        relyingPartyHash,
        Buffer.from([0x45]),
        Buffer.alloc(20),
        Buffer.from([0, credentialId.length]),
        credentialId,
        cose,
      ])
      const attestation = isoCBOR.encode(
        new Map<string, string | Buffer | Map<string, string>>([
          ['fmt', 'none'],
          ['authData', authData],
          ['attStmt', new Map()],
        ])
      )
      return {
        ...common,
        response: {
          clientDataJSON: client('webauthn.create', challenge).toString('base64url'),
          attestationObject: Buffer.from(attestation).toString('base64url'),
        },
      }
    },
    assertion(challenge: string, userHandle: string, flags: number, counter = 1) {
      const data = client('webauthn.get', challenge)
      const authData = Buffer.concat([relyingPartyHash, Buffer.from([flags, 0, 0, 0, counter])])
      const signature = sign(
        'sha256',
        Buffer.concat([authData, createHash('sha256').update(data).digest()]),
        privateKey
      )
      return {
        ...common,
        response: {
          userHandle,
          clientDataJSON: data.toString('base64url'),
          authenticatorData: authData.toString('base64url'),
          signature: signature.toString('base64url'),
        },
      }
    },
  }
}
