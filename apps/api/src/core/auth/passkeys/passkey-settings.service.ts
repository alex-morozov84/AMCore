import { randomBytes, randomUUID } from 'node:crypto'

import { Injectable } from '@nestjs/common'
import { z } from 'zod'

import { AuthErrorCode, passkeyNameSchema, type RequestPrincipal } from '@amcore/shared'

import { AppException } from '../../../common/exceptions/index.js'
import type { Prisma } from '../../../generated/prisma/client.js'
import { PrismaService } from '../../../prisma/index.js'
import { advanceAccountSecurity } from '../mfa/mfa-invalidation.js'
import {
  MfaPasswordIdentityService,
  type VerifiedPasswordIdentity,
} from '../mfa/mfa-password-identity.service.js'

import {
  beginPasskeyAttempt,
  consumePasskeyAttempt,
  matchesPasskeyAttempt,
  type PasskeyRequest,
} from './passkey-attempt.js'
import { PasskeyEvents } from './passkey-events.service.js'
import { verifyPasskeyLogin } from './passkey-login-proof.js'
import { PasskeyMailService } from './passkey-mail.service.js'
import type {
  PasskeyInventory,
  PasskeyOptions,
  PasskeyProofOutcome,
  SavedPasskey,
} from './passkey-openapi.js'
import { activePasskeySite, isLivePasskeyProof } from './passkey-policy.js'
import { lockPasskeySettings } from './passkey-settings-authority.js'
import {
  changedPasskey,
  rejectedPasskey,
  verifyPasskeyAttestation,
  type verifyPasskeyLoginSchema,
  type verifyPasskeyRegistrationSchema,
} from './passkey-wire.js'

export const passkeyIntent = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reauthenticate') }).strict(),
  z.object({ action: z.literal('add'), name: passkeyNameSchema }).strict(),
  z.object({ action: z.literal('revoke'), id: z.uuid(), endSessions: z.boolean() }).strict(),
  z.object({ action: z.literal('password') }).strict(),
])

const passkeyLimit = 12

@Injectable()
export class PasskeySettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: MfaPasswordIdentityService,
    private readonly events: PasskeyEvents,
    private readonly mail: PasskeyMailService
  ) {}

  async list(principal: RequestPrincipal, request: PasskeyRequest): Promise<PasskeyInventory> {
    return this.prisma.$transaction(async (tx) => {
      const current = await lockPasskeySettings(tx, principal, request, false)
      const site = await activePasskeySite(tx, request.browser.audience, request.origin)
      const credentials = await tx.passkeyCredential.findMany({
        where: { userId: principal.sub, revokedAt: null },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true, rpId: true, createdAt: true, lastUsedAt: true },
      })
      return {
        enabled: !!site,
        currentRpId: site?.rpId ?? null,
        hasPassword: !!current.user.passwordHash,
        emailVerified: current.user.emailVerified,
        limit: passkeyLimit,
        credentials: credentials.map(passkeySummary),
      }
    })
  }

  async proofOptions(
    principal: RequestPrincipal,
    request: PasskeyRequest,
    intent: z.infer<typeof passkeyIntent>
  ): Promise<PasskeyOptions> {
    return this.prisma.$transaction(async (tx) => {
      const current = await lockPasskeySettings(tx, principal, request, false)
      return beginPasskeyAttempt(tx, request, 'settings-proof', {
        userId: principal.sub,
        familyId: current.family.id,
        securityVersion: current.version,
        data: intent,
        omitProofCredential: intent.action === 'revoke' ? intent.id : undefined,
      })
    })
  }

  async proofVerify(
    principal: RequestPrincipal,
    request: PasskeyRequest,
    input: z.infer<typeof verifyPasskeyLoginSchema>
  ): Promise<PasskeyProofOutcome> {
    const verified = await verifyPasskeyLogin(this.prisma, request, input, 'settings-proof')
    const intent = passkeyIntent.parse(verified.attempt.data)
    const outcome = await this.prisma.$transaction(async (tx) => {
      const current = await lockPasskeySettings(tx, principal, request, false)
      if (
        verified.userId !== principal.sub ||
        verified.attempt.familyId !== current.family.id ||
        verified.attempt.securityVersion !== current.version
      )
        throw changedPasskey()
      if (intent.action === 'revoke' && intent.id === verified.proof.credentialId)
        throw rejectedPasskey()
      await verified.commit(tx)
      if (intent.action === 'add' && !current.secondFactorMissing) {
        if (!current.user.emailVerified) throw rejectedPasskey()
        const challenge = await this.registrationOptions(
          tx,
          principal,
          request,
          intent.name,
          current,
          verified.proof
        )
        return { kind: 'add' as const, ...challenge }
      }
      if (intent.action === 'revoke' && !current.secondFactorMissing) {
        await this.revokeLocked(tx, request, current, intent)
        return { kind: 'revoke' as const }
      }
      if (intent.action === 'password') {
        return {
          kind: 'password' as const,
          email: await this.mail.stageFirstPassword(
            tx,
            principal.sub,
            current.family.id,
            request,
            verified.proof,
            verified.verifiedAt
          ),
        }
      }
      await tx.authSessionFamily.update({
        where: { id: current.family.id },
        data: {
          primaryMethod: 'passkey',
          primaryAt: verified.verifiedAt,
          primaryProofId: randomUUID(),
          primaryPasskeyId: verified.proof.credentialId,
          primaryPasskeyGeneration: verified.proof.generation,
        },
      })
      await this.events.verified(tx, principal.sub, verified.attempt.id)
      if (intent.action !== 'reauthenticate')
        return { kind: 'settings_confirmation' as const, secondFactorMissing: true as const }
      return { kind: 'reauthenticate' as const, secondFactorMissing: current.secondFactorMissing }
    })
    if (outcome.kind === 'password') {
      await this.mail.sendFirstPassword(outcome.email.row, outcome.email.token)
      return { kind: 'password' as const }
    }
    return outcome
  }

  async beginAdd(
    principal: RequestPrincipal,
    request: PasskeyRequest,
    input: { name: string; password: string },
    source: string
  ): Promise<PasskeyOptions> {
    const identity = await this.passwordIdentity(principal, input.password, source)
    return this.prisma.$transaction(async (tx) => {
      const current = await lockPasskeySettings(tx, principal, request, true)
      if (!current.user.emailVerified || !identity.matches(current.user, current.version))
        throw rejectedPasskey()
      return this.registrationOptions(tx, principal, request, input.name, current)
    })
  }

  async finishAdd(
    principal: RequestPrincipal,
    request: PasskeyRequest,
    input: z.infer<typeof verifyPasskeyRegistrationSchema>
  ): Promise<SavedPasskey> {
    const attempt = await this.prisma.passkeyAttempt.findUnique({ where: { id: input.attemptId } })
    if (!matchesPasskeyAttempt(attempt, request, 'add') || attempt.userId !== principal.sub)
      throw changedPasskey()
    const { name, authorization } = z
      .object({
        name: passkeyNameSchema,
        authorization: z
          .object({ credentialId: z.uuid(), generation: z.number().int().positive() })
          .optional(),
      })
      .parse(attempt.data)
    const details = await verifyPasskeyAttestation(attempt, input.response)
    return this.prisma.$transaction(async (tx) => {
      const current = await lockPasskeySettings(tx, principal, request, true)
      if (
        !current.user.emailVerified ||
        attempt.familyId !== current.family.id ||
        attempt.securityVersion !== current.version
      )
        throw changedPasskey()
      if (authorization && !(await isLivePasskeyProof(tx, principal.sub, authorization)))
        throw changedPasskey()
      await this.assertSpace(tx, principal.sub)
      await consumePasskeyAttempt(tx, attempt, request)
      const item = await tx.passkeyCredential.create({
        data: {
          userId: principal.sub,
          rpId: attempt.rpId,
          name,
          credentialId: details.credential.id,
          publicKey: new Uint8Array(details.credential.publicKey),
          counter: BigInt(details.credential.counter),
          transports: details.credential.transports ?? [],
          backupEligible: details.credentialDeviceType === 'multiDevice',
          backedUp: details.credentialBackedUp,
        },
        select: { id: true, name: true, rpId: true, createdAt: true, lastUsedAt: true },
      })
      await this.events.changed(tx, principal.sub, item.id, 'added')
      return passkeySummary(item)
    })
  }

  async rename(
    principal: RequestPrincipal,
    request: PasskeyRequest,
    id: string,
    name: string
  ): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      await lockPasskeySettings(tx, principal, request, false)
      const updated = await tx.passkeyCredential.updateMany({
        where: { id, userId: principal.sub, revokedAt: null },
        data: { name },
      })
      if (updated.count !== 1) throw changedPasskey()
    })
  }

  async revoke(
    principal: RequestPrincipal,
    request: PasskeyRequest,
    input: { id: string; password: string; endSessions: boolean },
    source: string
  ): Promise<void> {
    const identity = await this.passwordIdentity(principal, input.password, source)
    return this.prisma.$transaction(async (tx) => {
      const current = await lockPasskeySettings(tx, principal, request, true)
      if (!identity.matches(current.user, current.version)) throw rejectedPasskey()
      await this.revokeLocked(tx, request, current, input)
    })
  }

  private async revokeLocked(
    tx: Prisma.TransactionClient,
    request: PasskeyRequest,
    current: Awaited<ReturnType<typeof lockPasskeySettings>>,
    input: { id: string; endSessions: boolean }
  ): Promise<void> {
    const userId = current.user.id
    const key = await tx.passkeyCredential.findFirst({
      where: { id: input.id, userId, revokedAt: null },
    })
    if (!key) throw changedPasskey()
    if (!current.user.passwordHash) {
      const site = await activePasskeySite(tx, request.browser.audience, request.origin)
      const sameRealm = await tx.passkeyCredential.count({
        where: { id: { not: key.id }, userId, rpId: key.rpId, revokedAt: null },
      })
      if (!site || !sameRealm)
        throw new AppException(
          'Keep another sign-in method before revoking this key',
          409,
          AuthErrorCode.PASSKEY_LAST_SIGN_IN
        )
    }
    await tx.passkeyCredential.update({ where: { id: key.id }, data: { revokedAt: current.at } })
    if (input.endSessions) await advanceAccountSecurity(tx, userId)
    await this.events.changed(tx, userId, key.id, 'revoked', input.endSessions)
  }

  private async passwordIdentity(
    principal: RequestPrincipal,
    password: string,
    source: string
  ): Promise<VerifiedPasswordIdentity> {
    const user = await this.prisma.user.findUnique({
      where: { id: principal.sub },
      select: { emailCanonical: true },
    })
    if (!user) throw rejectedPasskey()
    const proof = await this.passwords.verify(user.emailCanonical, password, source)
    if (!proof)
      throw new AppException(
        'Account password confirmation failed',
        401,
        AuthErrorCode.PASSKEY_CONFIRMATION_PASSWORD_INVALID
      )
    return proof
  }

  private async registrationOptions(
    tx: Prisma.TransactionClient,
    principal: RequestPrincipal,
    request: PasskeyRequest,
    name: string,
    current: Awaited<ReturnType<typeof lockPasskeySettings>>,
    authorization?: { credentialId: string; generation: number }
  ): Promise<PasskeyOptions> {
    await this.assertSpace(tx, principal.sub)
    const site = await activePasskeySite(tx, request.browser.audience, request.origin)
    if (!site) throw changedPasskey()
    const subject = await tx.passkeySubject.upsert({
      where: { userId_rpId: { userId: principal.sub, rpId: site.rpId } },
      create: {
        userId: principal.sub,
        rpId: site.rpId,
        handle: randomBytes(32).toString('base64url'),
      },
      update: {},
    })
    const existing = await tx.passkeyCredential.findMany({
      where: { userId: principal.sub, rpId: site.rpId, revokedAt: null },
      select: { credentialId: true },
    })
    return beginPasskeyAttempt(tx, request, 'add', {
      userId: principal.sub,
      familyId: current.family.id,
      securityVersion: current.version,
      data: { name, ...(authorization && { authorization }) },
      registration: {
        handle: subject.handle,
        accountName: current.user.email,
        excludeIds: existing.map((key) => key.credentialId),
      },
    })
  }

  private async assertSpace(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    const count = await tx.passkeyCredential.count({ where: { userId, revokedAt: null } })
    if (count >= passkeyLimit)
      throw new AppException(
        'Account Passkey limit reached',
        409,
        AuthErrorCode.PASSKEY_LIMIT_REACHED
      )
  }
}

function passkeySummary(item: {
  id: string
  name: string
  rpId: string
  createdAt: Date
  lastUsedAt: Date | null
}): SavedPasskey {
  return {
    ...item,
    createdAt: item.createdAt.toISOString(),
    lastUsedAt: item.lastUsedAt?.toISOString() ?? null,
  }
}
