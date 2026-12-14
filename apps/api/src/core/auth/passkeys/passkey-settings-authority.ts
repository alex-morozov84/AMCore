import { AuthErrorCode, type RequestPrincipal } from '@amcore/shared'

import { AppException } from '../../../common/exceptions/index.js'
import type { AuthSessionFamily, Prisma } from '../../../generated/prisma/client.js'
import { accountRequiresMfa } from '../mfa/mfa-account-policy.js'
import { requiredMfaProofs } from '../mfa/mfa-policy.js'
import {
  capturePasswordStepUp,
  lockPasswordStepUp,
  type PasswordStepUpSnapshot,
} from '../password-step-up-authority.js'

import type { PasskeyRequest } from './passkey-attempt.js'
import { changedPasskey } from './passkey-wire.js'

export type PasskeySettingsSnapshot = PasswordStepUpSnapshot & {
  family: AuthSessionFamily
  secondFactorMissing: boolean
}

/** Reuses the existing exact-source locks without updating password freshness. */
export async function lockPasskeySettings(
  tx: Prisma.TransactionClient,
  principal: RequestPrincipal,
  request: PasskeyRequest,
  secondFactorRequired: boolean
): Promise<PasskeySettingsSnapshot> {
  const source = capturePasswordStepUp(principal)
  const { browser } = request
  if (
    !source.browser ||
    source.browser.contextId !== browser.contextId ||
    source.browser.generation !== browser.generation ||
    source.browser.bindingHash !== browser.bindingHash ||
    source.browser.audience !== browser.audience
  )
    throw changedPasskey()
  const snapshot = await lockPasswordStepUp(tx, source)
  if (!snapshot.family) throw changedPasskey()
  const account = await tx.mfaAccount.findUnique({ where: { userId: principal.sub } })
  const factor = await tx.mfaFactor.findUnique({
    where: { userId: principal.sub },
    select: { version: true },
  })
  const secondFactorMissing =
    accountRequiresMfa({
      systemRole: snapshot.user.systemRole,
      required: account?.required ?? false,
      emergencyRequired: account?.emergencyRequired ?? false,
      factorVersion: factor?.version ?? null,
    }) &&
    (!factor ||
      requiredMfaProofs(snapshot.family, factor.version, snapshot.at).includes('second_factor'))
  if (secondFactorRequired && secondFactorMissing)
    throw new AppException(
      'A current second factor is required',
      403,
      AuthErrorCode.STEP_UP_REQUIRED,
      {
        requiredProofs: ['second_factor'],
      }
    )

  return { ...snapshot, family: snapshot.family, secondFactorMissing }
}
