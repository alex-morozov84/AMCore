'use client'

import { useTranslations } from 'next-intl'
import { type ChangePasswordInput, changePasswordSchema } from '@amcore/shared'

import { useCurrentUser } from '@/entities/user'
import type { AuthActionBase } from '@/shared/api/auth-api'
import { useLocalizedForm } from '@/shared/hooks'
import { cn } from '@/shared/lib/utils'
import { ApiErrorAlert } from '@/shared/ui/api-error-alert'
import { Button } from '@/shared/ui/button'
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

import { usePasswordChange } from '../model/use-password-change'

interface ChangePasswordFormProps {
  actionBase?: AuthActionBase
  loginHref?: string
  signInAgainHref?: string
  idPrefix?: string
  className?: string
  onCancel?: () => void
}

export function ChangePasswordForm({
  actionBase = '/auth',
  loginHref = '/login',
  signInAgainHref = '/sign-in-again',
  idPrefix = 'change-password',
  className,
  onCancel,
}: ChangePasswordFormProps = {}) {
  const { data } = useCurrentUser()
  if (!data?.user || !data.contextSession || !data.user.hasPassword) return null
  return (
    <PasswordFields
      key={data.contextSession}
      email={data.user.email}
      contextSession={data.contextSession}
      {...{ actionBase, loginHref, signInAgainHref, idPrefix, className, onCancel }}
    />
  )
}

function PasswordFields({
  email,
  contextSession,
  actionBase,
  loginHref,
  signInAgainHref,
  idPrefix,
  className,
  onCancel,
}: ChangePasswordFormProps & {
  email: string
  contextSession: string
  actionBase: AuthActionBase
  idPrefix: string
  loginHref: string
}) {
  const t = useTranslations('account')
  const tAuth = useTranslations('auth')
  const tCommon = useTranslations('common')
  const form = useLocalizedForm<ChangePasswordInput>(changePasswordSchema, {
    defaultValues: { currentPassword: '', newPassword: '' },
  })
  const { submit, error, unknown } = usePasswordChange(
    form,
    actionBase,
    contextSession,
    loginHref,
    t('invalidCurrentPassword')
  )
  const pending = form.formState.isSubmitting

  return (
    <Form {...form}>
      <form
        method="post"
        className={cn('space-y-4', className)}
        onSubmit={form.handleSubmit(submit)}
        noValidate
      >
        <input
          type="hidden"
          id={`${idPrefix}-username`}
          name="username"
          autoComplete="username"
          value={email}
        />
        {unknown ? (
          <div role="alert">
            <p>{t('passwordChangeUnknown')}</p>
            <RouteProgressLink className="underline" href={signInAgainHref ?? '/sign-in-again'}>
              {tAuth('login')}
            </RouteProgressLink>
          </div>
        ) : (
          <ApiErrorAlert error={error} />
        )}
        {(['currentPassword', 'newPassword'] as const).map((name) => (
          <FormField
            key={name}
            control={form.control}
            name={name}
            render={({ field }) => (
              <FormItem>
                <FormLabel htmlFor={`${idPrefix}-${name}`}>
                  {name === 'currentPassword' ? t('currentPassword') : tAuth('newPassword')}
                </FormLabel>
                <FormControl id={`${idPrefix}-${name}`}>
                  <PasswordInput
                    {...field}
                    autoComplete={name === 'currentPassword' ? 'current-password' : 'new-password'}
                    showLabel={tCommon('showPassword')}
                    hideLabel={tCommon('hidePassword')}
                  />
                </FormControl>
                {name === 'newPassword' && (
                  <FormDescription>{tAuth('passwordRequirements')}</FormDescription>
                )}
                <FormMessage />
              </FormItem>
            )}
          />
        ))}
        <p className="text-sm text-muted-foreground">{t('passwordChangeSignOut')}</p>
        <div className="flex flex-wrap justify-end gap-2">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
              {tCommon('cancel')}
            </Button>
          )}
          <Button type="submit" disabled={pending || unknown}>
            {pending ? t('changingPassword') : t('changePassword')}
          </Button>
        </div>
      </form>
    </Form>
  )
}
