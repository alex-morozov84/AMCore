'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { type CatalogueLocale, productAdminPath } from '@amcore/shared'

import { LoginForm } from '@/features/auth-login'
import {
  type AuthActionBase,
  authActions,
  BrowserPreparationChangedError,
  PendingBrowserFlowError,
} from '@/shared/api/auth-api'
import { getErrorCode, getErrorStatus } from '@/shared/api/errors'
import { usePasskeyFeature } from '@/shared/lib/passkey-feature'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'
import { Button } from '@/shared/ui/button'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'

export interface SignInAgainPlacement {
  apiBase: AuthActionBase
  mfaHref: string
  destination: string
  entryKind?: 'console'
  recovery?: { href: string; description: string; label: string }
}
export function SignInAgainClient({
  placement,
  returnEntryId,
  locale,
  passkeys = false,
  passkeyRecovery = false,
}: {
  placement: SignInAgainPlacement
  returnEntryId?: string
  locale: CatalogueLocale
  passkeys?: boolean
  passkeyRecovery?: boolean
}) {
  const router = useRouteProgressRouter()
  const t = useTranslations('auth')
  const recovery = placement.recovery
  const consolePasskeys = usePasskeyFeature()
  const passkeyEnabled = placement.entryKind === 'console' ? consolePasskeys : passkeys
  const forgotPasswordHref =
    placement.apiBase === '/product-admin/auth'
      ? productAdminPath('/forgot-password')
      : placement.entryKind === 'console' && passkeyRecovery
        ? null
        : '/forgot-password'
  const [pendingFlow, setPendingFlow] = useState<string>()
  const [returnFailed, setReturnFailed] = useState(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const entry = {
    locale,
    entryKind: placement.entryKind,
    returnEntryId,
  }
  const actions = authActions(placement.apiBase, entry)
  async function submit<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await request()
    } catch (error) {
      if (
        returnEntryId &&
        active.current &&
        (error instanceof BrowserPreparationChangedError ||
          getErrorCode(error) === 'AUTH_CONTEXT_CHANGED' ||
          getErrorStatus(error) === 503)
      )
        setReturnFailed(true)
      if (error instanceof PendingBrowserFlowError && active.current)
        setPendingFlow(error.flowBinding)
      throw error
    }
  }
  if (pendingFlow)
    return (
      <div className="space-y-4">
        <p role="status">{t('existingSignInHelp')}</p>
        <RouteProgressLink href={`${placement.mfaHref}?flow=${encodeURIComponent(pendingFlow)}`}>
          {t('existingSignInAction')}
        </RouteProgressLink>
      </div>
    )
  return (
    <div className="space-y-4">
      <LoginForm
        passkeyBase={passkeyEnabled ? placement.apiBase : undefined}
        passkeyRecovery={passkeyRecovery}
        forgotPasswordHref={forgotPasswordHref}
        // A deliberate entry must wait for an explicit method before it claims the return.
        submitPasskey={
          passkeyEnabled
            ? (signal) =>
                submit(async () => {
                  const { passkeySignIn } = await import('@/shared/api/passkey-sign-in')
                  return passkeySignIn(placement.apiBase, false, signal, entry)
                })
            : undefined
        }
        adapter={{
          submit: (input) => submit(() => actions.login(input)),
          isCurrent: () => active.current,
          onMfaRequired: (flowBinding) =>
            router.replace(`${placement.mfaHref}?flow=${encodeURIComponent(flowBinding)}`),
          onSuccess: () => router.replace(placement.destination, { locale }),
        }}
      />
      {returnFailed && recovery && (
        <div className="space-y-3">
          <p role="status" className="text-sm text-muted-foreground">
            {recovery.description}
          </p>
          <Button
            variant="outline"
            onClick={() => router.replace(`${recovery.href}?entryId=${crypto.randomUUID()}`)}
          >
            {recovery.label}
          </Button>
        </div>
      )}
    </div>
  )
}
