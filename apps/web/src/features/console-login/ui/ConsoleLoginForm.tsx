'use client'

import { useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { AuthErrorCode, type LoginInput, loginSchema } from '@amcore/shared'

import {
  ActiveBrowserSessionError,
  BrowserPreparationChangedError,
  PendingBrowserFlowError,
} from '@/shared/api/auth-api'
import { getErrorCode } from '@/shared/api/errors'
import { useLocalizedForm } from '@/shared/hooks'
import {
  passkeyRetryFocus,
  passkeyWasDismissed,
  supportsPasskeys,
} from '@/shared/lib/passkey-browser'
import { usePasskeyFeature } from '@/shared/lib/passkey-feature'
import { ActiveBrowserSession } from '@/shared/ui/active-browser-session'
import { ApiErrorAlert } from '@/shared/ui/api-error-alert'
import { Button } from '@/shared/ui/button'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/shared/ui/form'
import { Input } from '@/shared/ui/input'
import { PasswordInput } from '@/shared/ui/password-input'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'

import { useConsoleLogin } from '../model/use-console-login'

export function ConsoleLoginForm() {
  const passwordT = useTranslations('common')
  const t = useTranslations('console')
  const auth = useTranslations('auth')
  const passkeys = usePasskeyFeature()
  const ready = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false
  )
  const supported = ready && passkeys && supportsPasskeys()
  const form = useLocalizedForm<LoginInput>(loginSchema, {
    defaultValues: { email: '', password: '' },
  })
  const { mutate, isPending, error, variables } = useConsoleLogin(form.setError)

  return (
    <Form {...form}>
      <form
        method="post"
        onSubmit={form.handleSubmit((data) => {
          if (ready && !isPending) mutate(data)
        })}
        noValidate
        className="space-y-4"
      >
        {error instanceof ActiveBrowserSessionError ? (
          <ActiveBrowserSession key={error.contextSession} session={error} />
        ) : error instanceof PendingBrowserFlowError ? (
          <RouteProgressLink href={`/mfa?flow=${encodeURIComponent(error.flowBinding)}`}>
            {auth('existingSignInAction')}
          </RouteProgressLink>
        ) : error instanceof BrowserPreparationChangedError ||
          getErrorCode(error) === AuthErrorCode.AUTH_CONTEXT_CHANGED ? (
          <p role="alert">{auth('retrySignInForm')}</p>
        ) : passkeyWasDismissed(error) ? (
          <p role="status">{t('passkeyTryAgain')}</p>
        ) : variables &&
          'passkey' in variables &&
          getErrorCode(error) === AuthErrorCode.INVALID_CREDENTIALS ? (
          <p role="alert">{t('passkeyRejected')}</p>
        ) : (
          <ApiErrorAlert error={error} />
        )}
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('loginEmail')}</FormLabel>
              <FormControl>
                <Input type="email" autoComplete="email" {...field} />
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
              <FormLabel>{t('loginPassword')}</FormLabel>
              <FormControl>
                <PasswordInput
                  showLabel={passwordT('showPassword')}
                  hideLabel={passwordT('hidePassword')}
                  autoComplete="current-password"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" className="w-full" disabled={!ready || isPending}>
          {isPending ? t('signingIn') : t('signIn')}
        </Button>
        {ready && passkeys && !supported && (
          <p className="text-sm text-muted-foreground">{t('passkeyUnavailable')}</p>
        )}
        {supported && (
          <Button
            type="button"
            className="w-full"
            variant="outline"
            disabled={isPending}
            focusableWhenDisabled={isPending && !!variables && 'passkey' in variables}
            onClick={(event) =>
              mutate({ passkey: true }, { onError: passkeyRetryFocus(event.currentTarget) })
            }
          >
            {t('passkeySignIn')}
          </Button>
        )}
      </form>
    </Form>
  )
}
