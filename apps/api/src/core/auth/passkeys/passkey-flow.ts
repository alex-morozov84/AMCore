import { z } from 'zod'

import type { MfaFlow, Prisma } from '../../../generated/prisma/client.js'

import { isLivePasskeyProof } from './passkey-policy.js'

const proofReference = z
  .object({ credentialId: z.uuid(), generation: z.number().int().positive() })
  .strict()

function flowReference(flow: MfaFlow): Prisma.JsonValue | undefined {
  return flow.data && typeof flow.data === 'object' && !Array.isArray(flow.data)
    ? flow.data.passkeyLogin
    : undefined
}

export function passkeyLoginReference(flow: MfaFlow): ReturnType<typeof proofReference.safeParse> {
  return proofReference.safeParse(flowReference(flow))
}

export async function currentPasskeyLogin(
  tx: Prisma.TransactionClient,
  flow: MfaFlow
): Promise<boolean> {
  if (flowReference(flow) === undefined) return true
  const proof = passkeyLoginReference(flow)
  return proof.success && (await isLivePasskeyProof(tx, flow.userId, proof.data))
}
