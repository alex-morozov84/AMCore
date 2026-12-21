'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { AuthErrorCode, productAdminPath, resetPasswordSchema } from '@amcore/shared'
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser'

import { startBrowserSignIn } from '@/shared/api/auth-api'
import { getErrorCode } from '@/shared/api/errors'
import { apiClient } from '@/shared/api/http-client'
import { useFormMutation, useLocalizedForm } from '@/shared/hooks'
import {
  passkeyRetryFocus,
  passkeyWasDismissed,
  supportsPasskeys,
} from '@/shared/lib/passkey-browser'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'
import { BrowserPreparationNotice } from '@/shared/ui/active-browser-session'
import { ApiErrorAlert } from '@/shared/ui/api-error-alert'
import { Button, buttonVariants } from '@/shared/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/shared/ui/form'
import { PasswordInput } from '@/shared/ui/password-input'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'

const passwordFields = resetPasswordSchema.pick({ password: true })
type Completion = { method: 'key' } | { method: 'password'; password: string }

type Base = '/auth' | '/product-admin/auth'

export function PasskeyMailCompletion({
  token,
  base,
  purpose,
  loginHref,
  enabled,
  contextSession,
  passwordRequirements,
  restartHref,
}: {
  token?: string
  base: Base
  purpose: 'signup' | 'loss' | 'firstPassword'
  loginHref: string
  enabled: boolean
  contextSession?: string
  passwordRequirements?: string
  restartHref?: string
}) {
  const t = useTranslations('passkeys')
  const router = useRouteProgressRouter()
  const common = useTranslations('common')
  const auth = useTranslations('auth')
  const [usePassword, setUsePassword] = useState(false)
  const choosePasswordButton = useRef<HTMLButtonElement>(null)
  const returnToChoice = useRef(false)
  const supported = useSyncExternalStore(
    () => () => undefined,
    supportsPasskeys,
    () => false
  )
  const form = useLocalizedForm(passwordFields, { defaultValues: { password: '' } })
  const completion = useFormMutation({
    setError: form.setError,
    retry: false,
    gcTime: 0,
    mutationFn: async (command: Completion) => {
      if (purpose === 'firstPassword' && command.method === 'password') {
        return apiClient.post(
          `${base}/passkeys`,
          { action: 'firstPassword', input: { token, password: command.password } },
          {
            headers: contextSession ? { 'x-amcore-context-session': contextSession } : undefined,
          }
        )
      }
      const attemptId = await startBrowserSignIn(base, {
        intent: purpose === 'signup' ? 'register' : 'recover',
      })
      const headers = { 'x-amcore-login-attempt': attemptId }
      const post = <Response,>(action: string, input: unknown) =>
        apiClient.post<Response>(`${base}/passkeys`, { action, input }, { headers })
      if (command.method === 'password')
        return post('recoverPassword', { token, password: command.password })
      const { startRegistration } = await import('@simplewebauthn/browser')
      const options = await post<{
        attemptId: string
        options: PublicKeyCredentialCreationOptionsJSON
      }>('mailOptions', { token, purpose })
      const response = await startRegistration({ optionsJSON: options.options })
      return post(purpose === 'signup' ? 'completeSignup' : 'recoverKey', {
        attemptId: options.attemptId,
        response,
      })
    },
    onError: (error) => {
      if (getErrorCode(error) === AuthErrorCode.TOKEN_INVALID) form.reset()
    },
    onSuccess: () => router.replace(purpose === 'signup' ? '/' : loginHref),
  })
  const code = getErrorCode(completion.error)
  const expired = !token || code === AuthErrorCode.TOKEN_INVALID
  const needsSource =
    !!token &&
    purpose === 'firstPassword' &&
    (!contextSession || code === AuthErrorCode.AUTH_CONTEXT_CHANGED)
  const signedIn = purpose === 'loss' && !!contextSession
  const signOut = useFormMutation({
    retry: false,
    mutationFn: () =>
      apiClient.post(`${base}/logout`, undefined, {
        headers: { 'x-amcore-context-session': contextSession ?? '' },
      }),
    onSuccess: () => router.refresh(),
  })
  const closed = expired || needsSource || signedIn || (purpose !== 'loss' && !enabled)
  const keyAvailable = enabled && supported && purpose !== 'firstPassword'
  const passwordVisible =
    purpose === 'firstPassword' || (purpose === 'loss' && (!keyAvailable || usePassword))
  const { setFocus } = form
  useEffect(() => {
    if (closed) return
    if (usePassword) setFocus('password')
    else if (returnToChoice.current && keyAvailable) {
      returnToChoice.current = false
      choosePasswordButton.current?.focus()
    }
  }, [closed, keyAvailable, setFocus, usePassword])
  const cancelled = passkeyWasDismissed(completion.error)
  const restartLabel = purpose === 'firstPassword' ? 'returnToSecurity' : 'requestNewLink'
  return (
    <Card className="w-full max-w-md">
      <CardHeader className="text-center">
        <CardTitle as="h1" className="text-2xl">
          {t(
            purpose === 'signup'
              ? 'completeSignup'
              : purpose === 'firstPassword'
                ? 'setPassword'
                : 'recovery'
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {cancelled ? (
          <p role="status">{t('tryCreationAgain')}</p>
        ) : (
          <BrowserPreparationNotice
            error={needsSource ? undefined : completion.error}
            mfaHref={base === '/product-admin/auth' ? productAdminPath('/mfa') : '/mfa'}
            registration={purpose === 'signup'}
          />
        )}
        {!token && <p role="alert">{t('invalidLink')}</p>}
        {needsSource && <p role="status">{t('firstPasswordSource')}</p>}
        {signedIn && !expired && (
          <>
            <p>{t('recoverySignOut')}</p>
            <ApiErrorAlert error={signOut.error} />
            <Button onClick={() => signOut.mutate()} disabled={signOut.isPending} type="button">
              {auth('logout')}
            </Button>
          </>
        )}
        {token && !expired && !needsSource && !enabled && purpose !== 'loss' && (
          <p>{t('disabled')}</p>
        )}
        {closed && restartHref && (
          <RouteProgressLink className={buttonVariants({ variant: 'outline' })} href={restartHref}>
            {t(restartLabel)}
          </RouteProgressLink>
        )}
        {!closed && purpose === 'signup' && <p>{t('signupDevice')}</p>}
        {!closed && purpose === 'loss' && <p>{t('recoveryWarning')}</p>}
        {!closed && purpose === 'firstPassword' && <p>{t('firstPasswordWarning')}</p>}
        {!closed && purpose === 'signup' && !supported && <p>{t('openOnOtherDevice')}</p>}
        {!closed && keyAvailable && purpose === 'loss' && !usePassword && (
          <p>{t('chooseRecoveryMethod')}</p>
        )}
        {!closed && keyAvailable && !usePassword && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={completion.isPending}
              focusableWhenDisabled
              onClick={(event) => {
                form.reset()
                completion.mutate(
                  { method: 'key' },
                  { onError: passkeyRetryFocus(event.currentTarget) }
                )
              }}
            >
              {t('createKey')}
            </Button>
            {purpose === 'loss' && (
              <Button
                type="button"
                variant="outline"
                ref={choosePasswordButton}
                disabled={completion.isPending}
                onClick={() => {
                  completion.reset()
                  setUsePassword(true)
                }}
              >
                {t('choosePassword')}
              </Button>
            )}
          </div>
        )}
        {!closed && passwordVisible && (
          <Form {...form}>
            <form
              method="post"
              noValidate
              className="space-y-4"
              onSubmit={form.handleSubmit(({ password }) => {
                if (!completion.isPending) completion.mutate({ method: 'password', password })
              })}
            >
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('newPassword')}</FormLabel>
                    <FormControl>
                      <PasswordInput
                        {...field}
                        autoComplete="new-password"
                        disabled={completion.isPending}
                        showLabel={common('showPassword')}
                        hideLabel={common('hidePassword')}
                      />
                    </FormControl>
                    {passwordRequirements && (
                      <FormDescription>{passwordRequirements}</FormDescription>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type="submit" variant="default" disabled={completion.isPending}>
                {t('setPassword')}
              </Button>
            </form>
          </Form>
        )}
        {!closed && usePassword && keyAvailable && (
          <Button
            type="button"
            variant="ghost"
            disabled={completion.isPending}
            onClick={() => {
              form.reset()
              completion.reset()
              returnToChoice.current = true
              setUsePassword(false)
            }}
          >
            {t('changeRecoveryMethod')}
          </Button>
        )}
        <RouteProgressLink className="block text-sm text-primary underline" href={loginHref}>
          {t('backToSignIn')}
        </RouteProgressLink>
      </CardContent>
    </Card>
  )
}
