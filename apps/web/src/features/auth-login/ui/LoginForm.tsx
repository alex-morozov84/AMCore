'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import {
  AuthErrorCode,
  type LoginInput,
  loginSchema,
  type MfaBrowserSignInPending,
} from '@amcore/shared'

import {
  ActiveBrowserSessionError,
  BrowserPreparationChangedError,
  PendingBrowserFlowError,
} from '@/shared/api/auth-api'
import { getErrorCode } from '@/shared/api/errors'
import type { PasskeyAuthBase, passkeySignIn } from '@/shared/api/passkey-sign-in'
import { useLocalizedForm } from '@/shared/hooks'
import type { CredentialFormAdapter } from '@/shared/lib/credential-form-adapter'
import {
  passkeyRetryFocus,
  passkeyWasDismissed,
  supportsPasskeys,
} from '@/shared/lib/passkey-browser'
import { ActiveBrowserSession } from '@/shared/ui/active-browser-session'
import { ApiErrorAlert } from '@/shared/ui/api-error-alert'
import { Button } from '@/shared/ui/button'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/shared/ui/form'
import { Input } from '@/shared/ui/input'
import { PasswordInput } from '@/shared/ui/password-input'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'

import { useLogin } from '../model/use-login'

const subscribe = () => () => undefined
const beforeHydration = () => false
const afterHydration = () => true

export interface LoginFormProps {
  adapter?: CredentialFormAdapter<LoginInput, MfaBrowserSignInPending>
  initialEmail?: string
  disabled?: boolean
  forgotPasswordHref?: string | null
  submitPasskey?: (signal: AbortSignal) => ReturnType<typeof passkeySignIn>
  passkeyBase?: PasskeyAuthBase
  passkeyRecovery?: boolean
}

export function LoginForm({
  adapter,
  initialEmail = '',
  disabled = false,
  forgotPasswordHref = '/forgot-password',
  passkeyBase,
  submitPasskey,
  passkeyRecovery = false,
}: LoginFormProps = {}) {
  const passwordT = useTranslations('common')
  const t = useTranslations('auth')

  const form = useLocalizedForm<LoginInput>(loginSchema, {
    defaultValues: {
      email: initialEmail,
      password: '',
    },
  })

  const autofill = !!passkeyBase && !submitPasskey
  const attempt = useRef<AbortController | null>(null)
  const ready = useSyncExternalStore(subscribe, afterHydration, beforeHydration)
  const supported = useSyncExternalStore(subscribe, supportsPasskeys, beforeHydration)
  const [method, setMethod] = useState<'password' | 'passkey' | 'conditional'>('password')
  const armed = useRef(false)
  const { mutate, isPending, error } = useLogin(form.setError, adapter, async (conditional) => {
    attempt.current?.abort()
    const operation = new AbortController()
    attempt.current = operation
    try {
      if (submitPasskey) return await submitPasskey(operation.signal)
      const { passkeySignIn: signIn } = await import('@/shared/api/passkey-sign-in')
      return await signIn(passkeyBase!, conditional, operation.signal)
    } finally {
      if (attempt.current === operation) attempt.current = null
    }
  })
  useEffect(() => () => attempt.current?.abort(), [])
  const armAutofill = () => {
    if (
      !autofill ||
      !supported ||
      armed.current ||
      isPending ||
      disabled ||
      typeof PublicKeyCredential === 'undefined'
    )
      return
    armed.current = true
    void PublicKeyCredential.isConditionalMediationAvailable?.()
      .then((available) => {
        if (available && armed.current) {
          setMethod('conditional')
          mutate({ conditional: true })
        }
      })
      .catch(() => undefined)
  }
  const onSubmit = (data: LoginInput) => {
    armed.current = false
    attempt.current?.abort()
    attempt.current = null
    if (ready && !disabled && !(isPending && method === 'passkey')) {
      setMethod('password')
      mutate(data)
    }
  }

  return (
    <Form {...form}>
      <form
        method="post"
        onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}
        noValidate
        className="space-y-4"
      >
        {error instanceof ActiveBrowserSessionError ? (
          <ActiveBrowserSession key={error.contextSession} session={error} />
        ) : error instanceof PendingBrowserFlowError && (!adapter || adapter.onMfaRequired) ? (
          <div className="space-y-2">
            <p role="status">{t('existingSignInHelp')}</p>
            {adapter ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => void adapter.onMfaRequired?.(error.flowBinding)}
              >
                {t('existingSignInAction')}
              </Button>
            ) : (
              <RouteProgressLink href={`/mfa?flow=${encodeURIComponent(error.flowBinding)}`}>
                {t('existingSignInAction')}
              </RouteProgressLink>
            )}
          </div>
        ) : method === 'conditional' ? null : error instanceof BrowserPreparationChangedError ||
          getErrorCode(error) === AuthErrorCode.AUTH_CONTEXT_CHANGED ? (
          <p role="alert">{t('retrySignInForm')}</p>
        ) : method === 'passkey' && passkeyWasDismissed(error) ? (
          <p role="status">{t('passkeyTryAgain')}</p>
        ) : method === 'passkey' && getErrorCode(error) === AuthErrorCode.INVALID_CREDENTIALS ? (
          <p role="alert">{t('passkeyRejected')}</p>
        ) : (
          <ApiErrorAlert error={error} />
        )}

        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('email')}</FormLabel>
              <FormControl>
                <Input
                  type="email"
                  placeholder="email@example.com"
                  {...field}
                  disabled={disabled}
                  autoComplete={autofill && supported ? 'username webauthn' : 'username'}
                  onFocus={armAutofill}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem>
              <div className="flex items-center justify-between">
                <FormLabel>{t('password')}</FormLabel>
                {/* `underline`, not `hover:underline` — see LoginPage's
                identical link-in-text-block reasoning below. */}
                {forgotPasswordHref && (
                  <RouteProgressLink
                    href={forgotPasswordHref}
                    className="text-sm text-primary underline"
                  >
                    {t('forgotPassword')}
                  </RouteProgressLink>
                )}
              </div>
              <FormControl>
                <PasswordInput
                  showLabel={passwordT('showPassword')}
                  hideLabel={passwordT('hidePassword')}
                  {...field}
                  disabled={disabled}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <Button
          type="submit"
          className="w-full"
          disabled={!ready || disabled || (isPending && method !== 'conditional')}
        >
          {isPending && method === 'password' ? t('loggingIn') : t('login')}
        </Button>
        {passkeyBase && supported && (
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={disabled || (isPending && method !== 'conditional')}
            focusableWhenDisabled={!disabled && isPending && method === 'passkey'}
            onClick={(event) => {
              armed.current = false
              setMethod('passkey')
              mutate({ conditional: false }, { onError: passkeyRetryFocus(event.currentTarget) })
            }}
          >
            {t('passkeySignIn')}
          </Button>
        )}
        {(passkeyBase || passkeyRecovery) && ready && (
          <div className="space-y-2 text-sm">
            {passkeyBase && !supported && (
              <p className="text-muted-foreground">{t('passkeyUnavailable')}</p>
            )}
            {forgotPasswordHref ? (
              <RouteProgressLink
                className="text-primary underline"
                href={`${forgotPasswordHref}?recovery=access`}
              >
                {t(passkeyBase ? 'passkeyRecovery' : 'accessRecoveryLink')}
              </RouteProgressLink>
            ) : (
              <p>{t('trustedAccessRecovery')}</p>
            )}
          </div>
        )}
      </form>
    </Form>
  )
}
