import { randomUUID } from 'node:crypto'

import { AuthErrorCode } from '@amcore/shared'

import { AppException } from '../../../common/exceptions/index.js'
import type {
  BrowserAuthContext,
  PasskeyAttempt,
  Prisma,
} from '../../../generated/prisma/client.js'
import type { BrowserRequestBinding } from '../mfa/browser-binding.js'
import { matchesBrowserRevision } from '../mfa/browser-context.repository.js'
import { mfaDatabaseClock } from '../mfa/mfa-transaction.js'

import type { PasskeyOptions } from './passkey-openapi.js'
import { activePasskeySite, lockPasskeyPolicy } from './passkey-policy.js'
import { changedPasskey, passkeyAlgorithms, rejectedPasskey } from './passkey-wire.js'

const challengeSeconds = 300

export interface PasskeyRequest {
  browser: BrowserRequestBinding
  origin: string
}

export type PasskeyPurpose =
  'login' | 'add' | 'reauthenticate' | 'register' | 'recover' | 'settings-proof'

interface PreparedAttempt {
  userId?: string
  familyId?: string
  securityVersion?: number
  data?: Prisma.InputJsonValue
  omitProofCredential?: string
  registration?: {
    handle: string
    accountName: string
    excludeIds: string[]
  }
}

/** Holds the browser lock first and never supersedes a live or provisional sign-in by merely offering a key. */
export async function beginPasskeyAttempt(
  tx: Prisma.TransactionClient,
  request: PasskeyRequest,
  purpose: PasskeyPurpose,
  prepared: PreparedAttempt = {}
): Promise<PasskeyOptions> {
  const { browser, origin } = request
  await tx.$executeRaw`SET LOCAL lock_timeout = '2s'`
  await tx.$queryRaw`SELECT id FROM core.browser_auth_contexts WHERE id = ${browser.contextId} FOR UPDATE`
  const context = await tx.browserAuthContext.findUnique({ where: { id: browser.contextId } })
  const now = await mfaDatabaseClock(tx)
  if (
    !matchesBrowserRevision(context, browser, now) ||
    context.bindingHash !== browser.bindingHash ||
    context.audience !== browser.audience ||
    !(await admitsPasskeyAttempt(tx, context, purpose))
  )
    throw changedPasskey()
  await lockPasskeyPolicy(tx)
  const site = await activePasskeySite(tx, browser.audience, origin)
  if (!site) throw changedPasskey()
  const allowed =
    purpose === 'settings-proof'
      ? await settingsProofCredentials(tx, site.rpId, prepared)
      : undefined
  const { generateAuthenticationOptions, generateRegistrationOptions } =
    await import('@simplewebauthn/server')
  const options = prepared.registration
    ? await generateRegistrationOptions({
        rpName: new URL(origin).hostname,
        rpID: site.rpId,
        userID: new Uint8Array(Buffer.from(prepared.registration.handle, 'base64url')),
        userName: prepared.registration.accountName,
        attestationType: 'none',
        timeout: challengeSeconds * 1000,
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        excludeCredentials: prepared.registration.excludeIds.map((id) => ({ id })),
        supportedAlgorithmIDs: passkeyAlgorithms,
      })
    : await generateAuthenticationOptions({
        rpID: site.rpId,
        allowCredentials: allowed,
        timeout: challengeSeconds * 1000,
        userVerification: 'required',
      })
  const attempt = {
    id: randomUUID(),
    purpose,
    bindingHash: browser.bindingHash,
    browserContext: context.id,
    browserRevision: context.generation,
    audience: browser.audience,
    generation: site.generation,
    origin,
    rpId: site.rpId,
    challenge: options.challenge,
    userId: prepared.userId,
    familyId: prepared.familyId,
    securityVersion: prepared.securityVersion,
    data: prepared.data ?? {},
    expiresAt: new Date(
      Math.min(context.expiresAt.getTime(), now.getTime() + challengeSeconds * 1000)
    ),
  }
  await tx.passkeyAttempt.upsert({
    where: { browserContext_purpose: { browserContext: context.id, purpose } },
    create: attempt,
    update: attempt,
  })
  return { attemptId: attempt.id, options: { ...options } }
}

async function admitsPasskeyAttempt(
  tx: Prisma.TransactionClient,
  context: BrowserAuthContext,
  purpose: PasskeyPurpose
): Promise<boolean> {
  if (purpose !== 'login' && purpose !== 'recover') return true
  if (context.state === 'empty' || context.state === 'logged_out') return true
  if (purpose !== 'login' || context.state !== 'published' || !context.currentFamilyId) return false
  // Account-wide revocation can leave the anchor published. Only a revoked exact
  // family may start discovery. Assertion verification still owns session reservation.
  return !!(await tx.authSessionFamily.findFirst({
    where: {
      id: context.currentFamilyId,
      browserContextId: context.id,
      publicationGeneration: context.generation,
      revokedAt: { not: null },
    },
    select: { id: true },
  }))
}

async function settingsProofCredentials(
  tx: Prisma.TransactionClient,
  rpId: string,
  prepared: PreparedAttempt
): Promise<{ id: string }[]> {
  if (!prepared.userId) throw changedPasskey()
  const credentials = await tx.passkeyCredential.findMany({
    where: {
      userId: prepared.userId,
      rpId,
      revokedAt: null,
      ...(prepared.omitProofCredential && { id: { not: prepared.omitProofCredential } }),
    },
    select: { credentialId: true },
  })
  if (!credentials.length) throw rejectedPasskey()
  return credentials.map(({ credentialId }) => ({ id: credentialId }))
}

export function matchesPasskeyAttempt(
  attempt: PasskeyAttempt | null,
  request: PasskeyRequest,
  purpose: PasskeyPurpose
): attempt is PasskeyAttempt {
  const { browser, origin } = request
  return (
    !!attempt &&
    attempt.purpose === purpose &&
    attempt.browserContext === browser.contextId &&
    attempt.browserRevision === browser.generation &&
    attempt.bindingHash === browser.bindingHash &&
    attempt.audience === browser.audience &&
    attempt.origin === origin
  )
}

/** Caller already holds the exact browser and sorted account locks. */
export async function consumePasskeyAttempt(
  tx: Prisma.TransactionClient,
  attempt: PasskeyAttempt,
  request: PasskeyRequest
): Promise<void> {
  await lockPasskeyPolicy(tx)
  const site = await activePasskeySite(tx, request.browser.audience, request.origin)
  const now = await mfaDatabaseClock(tx)
  if (site?.generation !== attempt.generation || site.rpId !== attempt.rpId) throw changedPasskey()
  if (attempt.purpose === 'add' && attempt.expiresAt <= now)
    throw new AppException(
      'Passkey confirmation expired',
      409,
      AuthErrorCode.PASSKEY_CONFIRMATION_EXPIRED
    )
  const deleted = await tx.passkeyAttempt.deleteMany({
    where: { id: attempt.id, expiresAt: { gt: now } },
  })
  if (deleted.count !== 1) throw changedPasskey()
}
