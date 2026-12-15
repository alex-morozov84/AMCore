import type { z } from 'zod'

import type { Prisma } from '../../../generated/prisma/client.js'
import { mfaDatabaseClock } from '../mfa/mfa-transaction.js'

import {
  consumePasskeyAttempt,
  matchesPasskeyAttempt,
  type PasskeyPurpose,
  type PasskeyRequest,
} from './passkey-attempt.js'
import type { PasskeyProofReference } from './passkey-policy.js'
import {
  changedPasskey,
  rejectedPasskey,
  verifyPasskeyAssertion,
  type verifyPasskeyLoginSchema,
} from './passkey-wire.js'

export interface VerifiedPasskeyLogin {
  userId: string
  verifiedAt: Date
  proof: PasskeyProofReference
  attempt: NonNullable<
    Awaited<ReturnType<Prisma.TransactionClient['passkeyAttempt']['findUnique']>>
  >
  commit(tx: Prisma.TransactionClient): Promise<void>
}

export async function verifyPasskeyLogin(
  db: Prisma.TransactionClient,
  request: PasskeyRequest,
  input: z.infer<typeof verifyPasskeyLoginSchema>,
  purpose: PasskeyPurpose = 'login'
): Promise<VerifiedPasskeyLogin> {
  const attempt = await db.passkeyAttempt.findUnique({ where: { id: input.attemptId } })
  if (!matchesPasskeyAttempt(attempt, request, purpose)) throw changedPasskey()
  const credential = await db.passkeyCredential.findUnique({
    where: { rpId_credentialId: { rpId: attempt.rpId, credentialId: input.response.id } },
  })
  const handle = input.response.response.userHandle
  if (
    !credential ||
    credential.revokedAt ||
    (!handle && (purpose !== 'settings-proof' || attempt.userId !== credential.userId)) ||
    (attempt.userId && attempt.userId !== credential.userId)
  )
    throw rejectedPasskey()
  const subject = await db.passkeySubject.findUnique({
    where: { userId_rpId: { userId: credential.userId, rpId: attempt.rpId } },
  })
  // With an allow list, an authenticator may omit the handle. Only a
  // settings challenge already bound to this account can accept that result.
  if (!subject || (handle && subject.handle !== handle)) throw rejectedPasskey()
  const result = await verifyPasskeyAssertion(attempt, credential, input.response)
  return {
    userId: credential.userId,
    attempt,
    verifiedAt: await mfaDatabaseClock(db),
    proof: { credentialId: credential.id, generation: attempt.generation },
    async commit(tx) {
      await consumePasskeyAttempt(tx, attempt, request)
      const update = await tx.passkeyCredential.updateMany({
        where: { id: credential.id, revokedAt: null, counter: credential.counter },
        data: {
          counter: BigInt(result.newCounter),
          backedUp: result.credentialBackedUp,
          lastUsedAt: await mfaDatabaseClock(tx),
        },
      })
      if (update.count !== 1) throw changedPasskey()
    },
  }
}
