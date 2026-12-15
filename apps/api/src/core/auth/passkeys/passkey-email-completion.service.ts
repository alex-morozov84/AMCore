import { randomBytes, randomUUID } from 'node:crypto'

import { Injectable } from '@nestjs/common'
import * as argon2 from 'argon2'
import { z } from 'zod'

import { coerceSupportedLocale, type RequestPrincipal } from '@amcore/shared'

import { EnvService } from '../../../env/env.service.js'
import type {
  PasskeyAttempt,
  PasskeyCredential,
  PasskeyMailIntent,
  Prisma,
  User,
} from '../../../generated/prisma/client.js'
import { acquireXactLock, PrismaService } from '../../../prisma/index.js'
import { lockAuthMailTokens } from '../auth-mail-token-lock.js'
import { lockBrowserLoginBinding } from '../mfa/browser-login-reservation.js'
import { advanceAccountSecurity } from '../mfa/mfa-invalidation.js'
import {
  type RegistrationBrowserIntent,
  writeRegistrationPublication,
} from '../mfa/mfa-registration-publication.js'
import { mfaDatabaseClock } from '../mfa/mfa-transaction.js'
import { TokenService } from '../token.service.js'
import { TokenManagerService } from '../token-manager.service.js'

import {
  beginPasskeyAttempt,
  consumePasskeyAttempt,
  matchesPasskeyAttempt,
  type PasskeyRequest,
} from './passkey-attempt.js'
import { PasskeyEvents } from './passkey-events.service.js'
import { eligibleRecoveryAccount, readPasskeyMail } from './passkey-mail.service.js'
import type { PasskeyOptions } from './passkey-openapi.js'
import { activePasskeySite, isLivePasskeyProof } from './passkey-policy.js'
import { lockPasskeySettings } from './passkey-settings-authority.js'
import {
  changedPasskey,
  verifyPasskeyAttestation,
  type verifyPasskeyRegistrationSchema,
} from './passkey-wire.js'

type Attestation = Awaited<ReturnType<typeof verifyPasskeyAttestation>>

type CreationInput = z.infer<typeof verifyPasskeyRegistrationSchema>
const payload = z
  .object({ tokenHash: z.string().length(64), handle: z.string().length(43) })
  .strict()

@Injectable()
export class PasskeyEmailCompletionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly env: EnvService,
    private readonly tokens: TokenService,
    private readonly mailTokens: TokenManagerService,
    private readonly events: PasskeyEvents
  ) {}

  async options(
    request: PasskeyRequest,
    token: string,
    purpose: 'signup' | 'loss'
  ): Promise<PasskeyOptions> {
    if (!this.env.get('PASSKEYS_CONFIGURED')) throw changedPasskey()
    return this.prisma.$transaction(async (tx) => {
      const row = await readPasskeyMail(tx, { token, purpose, ...mailSite(request) })
      const site = await activePasskeySite(tx, request.browser.audience, request.origin)
      if (
        !site ||
        (purpose === 'signup' &&
          (!this.signupAllowed(site.registrationMode) || row.passkeyGeneration !== site.generation))
      )
        throw changedPasskey()
      const current = row.userId ? await eligibleRecoveryAccount(tx, row.userId) : null
      if (purpose === 'loss' && !matchesRecovery(row, current)) throw changedPasskey()
      const subject = row.userId
        ? await tx.passkeySubject.findUnique({
            where: { userId_rpId: { userId: row.userId, rpId: site.rpId } },
          })
        : null
      const handle = subject?.handle ?? randomBytes(32).toString('base64url')
      return beginPasskeyAttempt(tx, request, purpose === 'signup' ? 'register' : 'recover', {
        userId: row.userId ?? undefined,
        securityVersion: row.securityVersion ?? undefined,
        data: { tokenHash: row.tokenHash, handle },
        registration: { handle, accountName: row.email, excludeIds: [] },
      })
    })
  }

  async signup(
    request: PasskeyRequest,
    input: CreationInput,
    intent: RegistrationBrowserIntent,
    metadata: { userAgent?: string; ipAddress?: string }
  ): Promise<{ user: User; issued: Awaited<ReturnType<typeof writeRegistrationPublication>> }> {
    const { attempt, data, proof } = await this.verifiedAttempt(request, input, 'register')
    const userId = randomUUID()
    return this.prisma.$transaction(async (tx) => {
      const locked = await lockBrowserLoginBinding(tx, intent.browser, userId)
      if (!locked || !['empty', 'logged_out'].includes(locked.context.state)) throw changedPasskey()
      await consumePasskeyAttempt(tx, attempt, request)
      const row = await this.consumeMail(tx, data.tokenHash, request, 'signup')
      const site = await activePasskeySite(tx, request.browser.audience, request.origin)
      if (!this.signupAllowed(site?.registrationMode) || row.passkeyGeneration !== site?.generation)
        throw changedPasskey()
      const user = await tx.user.create({
        data: {
          id: userId,
          name: row.name,
          email: row.email,
          emailCanonical: row.emailCanonical,
          emailVerified: true,
          passkeyRegistration: true,
          locale: coerceSupportedLocale(row.locale),
        },
      })
      const credential = await this.storeKey(tx, userId, attempt.rpId, data.handle, proof)
      await this.events.changed(tx, userId, credential.id, 'added')
      const issued = await writeRegistrationPublication(tx, this.tokens, {
        user,
        intent,
        locked,
        ...metadata,
        passkey: { credentialId: credential.id, generation: attempt.generation },
      })
      return { user, issued }
    })
  }

  async recoveryKey(request: PasskeyRequest, input: CreationInput): Promise<void> {
    const { attempt, data, proof } = await this.verifiedAttempt(request, input, 'recover')
    if (!attempt.userId) throw changedPasskey()
    const userId = attempt.userId
    await this.prisma.$transaction(async (tx) => {
      const locked = await lockBrowserLoginBinding(tx, request.browser, userId)
      if (!locked || !['empty', 'logged_out'].includes(locked.context.state)) throw changedPasskey()
      await lockAuthMailTokens(tx, userId)
      await consumePasskeyAttempt(tx, attempt, request)
      const row = await this.consumeMail(tx, data.tokenHash, request, 'loss')
      if (row.userId !== userId || !matchesRecovery(row, await eligibleRecoveryAccount(tx, userId)))
        throw changedPasskey()
      await this.endRecovery(tx, userId)
      await this.storeKey(tx, userId, attempt.rpId, data.handle, proof)
    })
  }

  async recoveryPassword(request: PasskeyRequest, token: string, password: string): Promise<void> {
    const hint = await readPasskeyMail(this.prisma, {
      token,
      purpose: 'loss',
      ...mailSite(request),
    })
    if (!hint.userId) throw changedPasskey()
    const userId = hint.userId
    const passwordHash = await argon2.hash(password)
    await this.prisma.$transaction(async (tx) => {
      const locked = await lockBrowserLoginBinding(tx, request.browser, userId)
      if (!locked || !['empty', 'logged_out'].includes(locked.context.state)) throw changedPasskey()
      await lockAuthMailTokens(tx, userId)
      const row = await this.consumeMail(tx, hint.tokenHash, request, 'loss')
      if (row.userId !== userId || !matchesRecovery(row, await eligibleRecoveryAccount(tx, userId)))
        throw changedPasskey()
      await tx.user.update({ where: { id: userId }, data: { passwordHash } })
      await this.endRecovery(tx, userId)
    })
  }

  async firstPassword(
    principal: RequestPrincipal,
    request: PasskeyRequest,
    token: string,
    password: string
  ): Promise<void> {
    const passwordHash = await argon2.hash(password)
    return this.prisma.$transaction(async (tx) => {
      const current = await lockPasskeySettings(tx, principal, request, false)
      await lockAuthMailTokens(tx, principal.sub)
      const row = await readPasskeyMail(tx, {
        token,
        purpose: 'first_password',
        ...mailSite(request),
      })
      const eligible = await eligibleRecoveryAccount(tx, principal.sub)
      if (
        !matchesRecovery(row, eligible) ||
        row.familyId !== current.family.id ||
        !row.sourceKeyId ||
        !row.passkeyGeneration ||
        !(await isLivePasskeyProof(tx, principal.sub, {
          credentialId: row.sourceKeyId,
          generation: row.passkeyGeneration,
        }))
      )
        throw changedPasskey()
      await tx.user.update({ where: { id: principal.sub }, data: { passwordHash } })
      await tx.passkeyMailIntent.deleteMany({ where: { userId: principal.sub } })
      await this.mailTokens.invalidateLocked(tx, principal.sub, 'password-reset')
      await advanceAccountSecurity(tx, principal.sub)
    })
  }

  private signupAllowed(mode: string | undefined): boolean {
    return mode === 'passkey' && this.env.get('AUTH_PUBLIC_SIGNUP_ENABLED')
  }

  private async verifiedAttempt(
    request: PasskeyRequest,
    input: CreationInput,
    purpose: 'register' | 'recover'
  ): Promise<{ attempt: PasskeyAttempt; data: z.infer<typeof payload>; proof: Attestation }> {
    const attempt = await this.prisma.passkeyAttempt.findUnique({ where: { id: input.attemptId } })
    if (!matchesPasskeyAttempt(attempt, request, purpose)) throw changedPasskey()
    const data = payload.parse(attempt.data)
    return { attempt, data, proof: await verifyPasskeyAttestation(attempt, input.response) }
  }

  private async consumeMail(
    tx: Prisma.TransactionClient,
    tokenHash: string,
    request: PasskeyRequest,
    purpose: 'signup' | 'loss'
  ): Promise<PasskeyMailIntent> {
    const row = await tx.passkeyMailIntent.findUnique({ where: { tokenHash } })
    if (!row) throw changedPasskey()
    if (purpose === 'signup') await acquireXactLock(tx, `passkey-signup:${row.emailCanonical}`)
    const now = await mfaDatabaseClock(tx)
    const result = await tx.passkeyMailIntent.deleteMany({
      where: { tokenHash, purpose, ...mailSite(request), expiresAt: { gt: now } },
    })
    if (result.count !== 1) throw changedPasskey()
    return row
  }

  private async endRecovery(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    const now = await mfaDatabaseClock(tx)
    await tx.passkeyCredential.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    })
    await tx.passkeyMailIntent.deleteMany({ where: { userId } })
    await this.mailTokens.invalidateLocked(tx, userId, 'password-reset')
    await advanceAccountSecurity(tx, userId)
    await this.events.changed(tx, userId, randomUUID(), 'recovered', true)
  }

  private async storeKey(
    tx: Prisma.TransactionClient,
    userId: string,
    rpId: string,
    handle: string,
    details: Awaited<ReturnType<typeof verifyPasskeyAttestation>>
  ): Promise<PasskeyCredential> {
    const subject = await tx.passkeySubject.upsert({
      where: { userId_rpId: { userId, rpId } },
      create: { userId, rpId, handle },
      update: {},
    })
    if (subject.handle !== handle) throw changedPasskey()
    return tx.passkeyCredential.create({
      data: {
        userId,
        rpId,
        name: new URL(`https://${rpId}`).hostname,
        credentialId: details.credential.id,
        publicKey: new Uint8Array(details.credential.publicKey),
        counter: BigInt(details.credential.counter),
        transports: details.credential.transports ?? [],
        backupEligible: details.credentialDeviceType === 'multiDevice',
        backedUp: details.credentialBackedUp,
      },
    })
  }
}

function mailSite(request: PasskeyRequest): Pick<PasskeyMailIntent, 'origin' | 'audience'> {
  return { origin: request.origin, audience: request.browser.audience }
}

function matchesRecovery(
  row: PasskeyMailIntent,
  user: Awaited<ReturnType<typeof eligibleRecoveryAccount>>
): boolean {
  return (
    !!user &&
    row.userId === user.id &&
    row.emailCanonical === user.emailCanonical &&
    row.securityVersion === (user.mfaAccount?.securityVersion ?? 0)
  )
}
