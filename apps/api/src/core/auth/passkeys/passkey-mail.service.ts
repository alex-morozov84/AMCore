import { createHash, randomBytes } from 'node:crypto'

import { Injectable } from '@nestjs/common'

import {
  AuthErrorCode,
  coerceSupportedLocale,
  frontendAuthPath,
  type FrontendDestination,
  localizedFrontendUrl,
} from '@amcore/shared'

import { AppException } from '../../../common/exceptions/index.js'
import { EnvService } from '../../../env/env.service.js'
import type { PasskeyMailIntent, Prisma } from '../../../generated/prisma/client.js'
import { EmailService } from '../../../infrastructure/email/index.js'
import { acquireXactLock, PrismaService } from '../../../prisma/index.js'
import { resolveFrontendPlacement } from '../../frontend-context/frontend-placement.js'
import { AuthMailLimiter } from '../auth-mail-limiter.service.js'
import { lockAuthMailTokens } from '../auth-mail-token-lock.js'
import { EmailIdentityService } from '../email-identity.service.js'
import { accountRequiresMfa } from '../mfa/mfa-account-policy.js'
import { lockMfaAccounts, mfaDatabaseClock } from '../mfa/mfa-transaction.js'

import type { PasskeyRequest } from './passkey-attempt.js'
import { activePasskeySite, type PasskeyProofReference } from './passkey-policy.js'
import { changedPasskey } from './passkey-wire.js'

const emailTokenHash = (token: string): string => createHash('sha256').update(token).digest('hex')

type RecoveryAccount = Prisma.UserGetPayload<{
  include: { mfaAccount: true; mfaFactor: { select: { version: true } } }
}>

@Injectable()
export class PasskeyMailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly identity: EmailIdentityService,
    private readonly limiter: AuthMailLimiter,
    private readonly env: EnvService
  ) {}

  async signup(
    input: { email: string; name?: string; locale?: string },
    origin: string
  ): Promise<void> {
    if (!this.env.get('PASSKEYS_CONFIGURED')) throw changedPasskey()
    const site = await activePasskeySite(this.prisma, 'product', origin)
    if (!site || site.registrationMode !== 'passkey' || !this.env.get('AUTH_PUBLIC_SIGNUP_ENABLED'))
      throw changedPasskey()
    const email = this.identity.normalizeForStorage(input.email)
    const emailCanonical = this.identity.canonicalize(email)
    await this.limiter.reserve(emailCanonical, 'email_verification')
    const token = randomBytes(32).toString('hex')
    const now = await mfaDatabaseClock(this.prisma)
    const locale = coerceSupportedLocale(input.locale ?? '')
    const created = await this.prisma.$transaction(async (tx) => {
      await acquireXactLock(tx, `passkey-signup:${emailCanonical}`)
      if (await tx.user.findUnique({ where: { emailCanonical }, select: { id: true } }))
        return false
      await tx.passkeyMailIntent.deleteMany({ where: { emailCanonical, purpose: 'signup' } })
      await tx.passkeyMailIntent.create({
        data: {
          tokenHash: emailTokenHash(token),
          purpose: 'signup',
          passkeyGeneration: site.generation,
          email,
          emailCanonical,
          locale,
          name: input.name,
          audience: 'product',
          origin,
          expiresAt: new Date(now.getTime() + 3600_000),
        },
      })
      return true
    })
    if (!created) return
    const verificationUrl = localizedFrontendUrl(origin, locale, '/passkey-registration', { token })
    await this.email
      .sendEmailVerificationEmail(email, {
        name: input.name ?? '',
        verificationUrl,
        expiresInHours: 1,
        locale,
      })
      .catch(() => undefined)
  }

  /** Caller has already applied the normal, enumeration-safe password recovery budget. */
  async loss(
    emailCanonical: string,
    origin: string,
    frontend: FrontendDestination
  ): Promise<boolean> {
    const hint = await this.prisma.user.findUnique({
      where: { emailCanonical },
      select: { id: true, passkeyRegistration: true, passwordHash: true },
    })
    if (!hint?.passkeyRegistration || hint.passwordHash) return false
    const token = randomBytes(32).toString('hex')
    const row = await this.prisma.$transaction(async (tx) => {
      await lockMfaAccounts(tx, [hint.id])
      await lockAuthMailTokens(tx, hint.id)
      const user = await eligibleRecoveryAccount(tx, hint.id)
      if (!user || user.emailCanonical !== emailCanonical) return null
      const now = await mfaDatabaseClock(tx)
      await tx.passkeyMailIntent.deleteMany({ where: { userId: user.id, purpose: 'loss' } })
      const locale = coerceSupportedLocale(user.locale)
      return tx.passkeyMailIntent.create({
        data: {
          tokenHash: emailTokenHash(token),
          purpose: 'loss',
          email: user.email,
          emailCanonical,
          locale,
          name: user.name,
          audience:
            frontend === 'admin' && origin !== resolveFrontendPlacement(this.env).site
              ? 'staff'
              : 'product',
          origin,
          userId: user.id,
          securityVersion: user.mfaAccount?.securityVersion ?? 0,
          expiresAt: new Date(now.getTime() + 900_000),
        },
      })
    })
    if (row) await this.sendLossLink(row, frontend, token)
    return true
  }

  async stageFirstPassword(
    tx: Prisma.TransactionClient,
    userId: string,
    familyId: string,
    request: PasskeyRequest,
    proof: PasskeyProofReference,
    verifiedAt: Date
  ): Promise<{ row: PasskeyMailIntent; token: string }> {
    await lockAuthMailTokens(tx, userId)
    const account = await eligibleRecoveryAccount(tx, userId)
    if (!account) throw changedPasskey()
    const token = randomBytes(32).toString('hex')
    const now = await mfaDatabaseClock(tx)
    const expiresAt = new Date(verifiedAt.getTime() + 300_000)
    if (expiresAt <= now) throw changedPasskey()
    await tx.passkeyMailIntent.deleteMany({ where: { userId, purpose: 'first_password' } })
    const row = await tx.passkeyMailIntent.create({
      data: {
        tokenHash: emailTokenHash(token),
        purpose: 'first_password',
        email: account.email,
        emailCanonical: account.emailCanonical,
        locale: account.locale,
        name: account.name,
        userId,
        familyId,
        sourceKeyId: proof.credentialId,
        passkeyGeneration: proof.generation,
        securityVersion: account.mfaAccount?.securityVersion ?? 0,
        audience: request.browser.audience,
        origin: request.origin,
        expiresAt,
      },
    })
    return { row, token }
  }

  async sendFirstPassword(row: PasskeyMailIntent, token: string): Promise<void> {
    const locale = coerceSupportedLocale(row.locale)
    const frontend = row.audience === 'staff' ? 'admin' : 'site'
    const resetUrl = localizedFrontendUrl(
      row.origin,
      locale,
      frontendAuthPath(frontend, '/passkey-password'),
      { token }
    )
    await this.email
      .sendPasswordResetEmail(row.email, {
        name: row.name ?? '',
        resetUrl,
        expiresInMinutes: 5,
        locale,
      })
      .catch(() => undefined)
  }

  private async sendLossLink(
    row: PasskeyMailIntent,
    frontend: FrontendDestination,
    token: string
  ): Promise<void> {
    const locale = coerceSupportedLocale(row.locale)
    const resetUrl = localizedFrontendUrl(
      row.origin,
      locale,
      frontendAuthPath(frontend, '/passkey-recovery'),
      { token }
    )
    await this.email
      .sendPasswordResetEmail(row.email, {
        name: row.name ?? '',
        resetUrl,
        expiresInMinutes: 15,
        locale,
      })
      .catch(() => undefined)
  }
}

export async function eligibleRecoveryAccount(
  tx: Prisma.TransactionClient,
  id: string
): Promise<RecoveryAccount | null> {
  const user = await tx.user.findUnique({
    where: { id },
    include: { mfaAccount: true, mfaFactor: { select: { version: true } } },
  })
  if (
    !user?.passkeyRegistration ||
    user.passwordHash ||
    !user.emailVerified ||
    accountRequiresMfa({
      systemRole: user.systemRole,
      required: user.mfaAccount?.required ?? false,
      emergencyRequired: user.mfaAccount?.emergencyRequired ?? false,
      factorVersion: user.mfaFactor?.version ?? null,
    })
  )
    return null
  return user
}

export async function readPasskeyMail(
  tx: Prisma.TransactionClient,
  input: {
    token: string
    purpose: 'signup' | 'loss' | 'first_password'
    origin: string
    audience: string
  }
): Promise<PasskeyMailIntent> {
  const row = await tx.passkeyMailIntent.findUnique({
    where: { tokenHash: emailTokenHash(input.token) },
  })
  if (
    !row ||
    row.purpose !== input.purpose ||
    row.origin !== input.origin ||
    row.audience !== input.audience ||
    row.expiresAt <= (await mfaDatabaseClock(tx))
  )
    throw new AppException('Invalid passkey email link', 401, AuthErrorCode.TOKEN_INVALID)
  return row
}
