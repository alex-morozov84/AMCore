'use client'

import { type ReactNode, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'

import type { AuthActionBase } from '@/shared/api/auth-api'
import { useLocalizedForm } from '@/shared/hooks'
import { cn } from '@/shared/lib/utils'
import { ApiErrorAlert } from '@/shared/ui/api-error-alert'
import { Button, buttonVariants } from '@/shared/ui/button'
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

import {
  type NewPasswordInput,
  newPasswordSchema,
  useResetPassword,
} from '../model/use-reset-password'

const subscribeToHydration = () => () => {}
const clientIsReady = () => true
const serverIsReady = () => false

interface ResetPasswordFormProps {
  /** The `?token=` query param `(auth)/reset-password/page.tsx` read from
   * the emailed link (`localizedFrontendUrl` on the backend). Absent when
   * the page is opened without one — a mistyped/stale link, not a
   * validation failure the form itself can recover from. */
  token?: string
  /** Server-rendered headings let the page retain its Server Component boundary. */
  header?: ReactNode
  successHeader?: ReactNode
  actionBase?: AuthActionBase
  loginHref?: string
  forgotPasswordHref?: string
}

/**
 * Three states, no client-side "confirm password" field invented —
 * `resetPasswordSchema` has none, matching `RegisterForm`'s single-password
 * precedent. Success stays in-page (a confirmation card + a link to
 * `/login`) rather than navigating there automatically: the backend
 * deletes every session on reset, so there is nothing to resume mid-flow.
 */
export function ResetPasswordForm({
  token,
  actionBase = '/auth',
  loginHref = '/login',
  forgotPasswordHref = '/forgot-password',
  header,
  successHeader,
}: ResetPasswordFormProps) {
  const passwordT = useTranslations('common')
  const t = useTranslations('auth')
  const tErrors = useTranslations('errors')
  const [submitted, setSubmitted] = useState(false)
  const ready = useSyncExternalStore(subscribeToHydration, clientIsReady, serverIsReady)

  const form = useLocalizedForm<NewPasswordInput>(newPasswordSchema, {
    defaultValues: { password: '' },
  })

  const { mutate, isPending, error } = useResetPassword(form.setError, actionBase)

  const render = (content: ReactNode) =>
    header == null ? (
      content
    ) : (
      <div className="space-y-6">
        {submitted ? successHeader : header}
        <div className="px-6">{content}</div>
      </div>
    )

  if (!token) {
    return render(
      <div className="space-y-4 text-center">
        <p className="text-sm text-destructive">{tErrors('TOKEN_INVALID')}</p>
        <RouteProgressLink href={forgotPasswordHref} className={cn(buttonVariants(), 'w-full')}>
          {t('requestNewLink')}
        </RouteProgressLink>
      </div>
    )
  }

  if (submitted) {
    return render(
      <div className="space-y-4 text-center">
        <p className="text-sm text-muted-foreground">{t('resetPasswordSuccess')}</p>
        <RouteProgressLink href={loginHref} className={cn(buttonVariants(), 'w-full')}>
          {t('login')}
        </RouteProgressLink>
      </div>
    )
  }

  const onSubmit = (data: NewPasswordInput) => {
    mutate({ ...data, token }, { onSuccess: () => setSubmitted(true) })
  }

  return render(
    <Form {...form}>
      <form method="post" onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
        <ApiErrorAlert error={error} />

        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('newPassword')}</FormLabel>
              <FormControl>
                <PasswordInput
                  showLabel={passwordT('showPassword')}
                  hideLabel={passwordT('hidePassword')}
                  {...field}
                  disabled={!ready}
                  autoComplete="new-password"
                />
              </FormControl>
              <FormDescription>{t('passwordRequirements')}</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <Button type="submit" className="w-full" disabled={!ready || isPending}>
          {isPending ? t('resettingPassword') : t('resetPasswordSubmit')}
        </Button>
      </form>
    </Form>
  )
}
