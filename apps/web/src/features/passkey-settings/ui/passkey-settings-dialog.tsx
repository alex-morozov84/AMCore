'use client'

import { useEffect, useId, useRef } from 'react'
import { useTranslations } from 'next-intl'
import {
  AuthErrorCode,
  type MfaProof,
  type MfaStepUpPending,
  passkeyAccountPasswordSchema,
  passkeyNameSchema,
} from '@amcore/shared'
import { z } from 'zod'

import { getErrorCode, getErrorStatus } from '@/shared/api/errors'
import { useLocalizedForm } from '@/shared/hooks'
import { setServerErrors } from '@/shared/lib/form-utils'
import { useFieldErrorTranslator } from '@/shared/lib/use-field-error-translator'
import { ApiErrorAlert } from '@/shared/ui/api-error-alert'
import { Button } from '@/shared/ui/button'
import { Checkbox } from '@/shared/ui/checkbox'
import { ConsoleStepUpProof } from '@/shared/ui/console-step-up-proof'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/shared/ui/form'
import { Input } from '@/shared/ui/input'
import { PasswordInput } from '@/shared/ui/password-input'

import type { PasskeyEdit } from '../model/change-passkey'

export function PasskeySettingsDialog({
  value,
  readyToCreate,
  pending,
  error,
  flow,
  confirmed,
  proofPending,
  proofErrorAt,
  onProof,
  canUseKey,
  hasPassword,
  finalFocus,
  onChange,
  onRestart,
  onClose,
  onSave,
}: {
  value: PasskeyEdit
  readyToCreate: boolean
  pending: boolean
  error: unknown
  flow: MfaStepUpPending | null
  confirmed: boolean
  proofPending: boolean
  proofErrorAt: number
  onProof: (proof: MfaProof | null) => void
  canUseKey: boolean
  hasPassword: boolean
  finalFocus: () => HTMLElement | null
  onChange: (value: PasskeyEdit) => void
  onRestart: () => void
  onClose: () => void
  onSave: (command: PasskeyEdit) => void
}) {
  const t = useTranslations('passkeys')
  const common = useTranslations('common')
  const mfa = useTranslations('accountMfa')
  const errors = useTranslations('errors')
  const translateError = useFieldErrorTranslator()
  const methodGroup = useId()
  const primary = useRef<HTMLButtonElement>(null)
  const action = value.kind === 'password' ? 'setPassword' : value.kind
  const needsProof = value.kind === 'add' || value.kind === 'revoke'
  const canSubmit = !needsProof || (value.method === 'password' ? hasPassword : canUseKey)
  const withPassword = !readyToCreate && needsProof && value.method === 'password' && hasPassword
  const withName = !readyToCreate && (value.kind === 'add' || value.kind === 'rename')
  const form = useLocalizedForm(
    z.object({
      name: withName ? passkeyNameSchema : z.string(),
      password: withPassword ? passkeyAccountPasswordSchema : z.string(),
      endSessions: z.boolean(),
    }),
    {
      defaultValues: {
        name: 'name' in value ? value.name : '',
        password: '',
        endSessions: value.kind === 'revoke' && value.endSessions,
      },
    }
  )
  const { resetField, setError, setFocus } = form
  const code = getErrorCode(error)
  const status = getErrorStatus(error)
  const wrongPassword = withPassword && code === AuthErrorCode.PASSKEY_CONFIRMATION_PASSWORD_INVALID
  useEffect(() => {
    if (pending) return
    if (wrongPassword) {
      setError(
        'password',
        {
          type: 'server',
          message: errors('PASSKEY_CONFIRMATION_PASSWORD_INVALID'),
        },
        { shouldFocus: true }
      )
    } else {
      setServerErrors(error, setError, translateError)
    }
  }, [error, errors, pending, setError, translateError, wrongPassword])
  useEffect(() => {
    if (readyToCreate || flow) resetField('password')
  }, [readyToCreate, flow, resetField])
  useEffect(() => {
    if (flow || pending || (!readyToCreate && !confirmed)) return
    const frame = globalThis.requestAnimationFrame(() => {
      if (confirmed && withPassword) setFocus('password')
      else primary.current?.focus()
    })
    return () => globalThis.cancelAnimationFrame(frame)
  }, [confirmed, flow, pending, readyToCreate, setFocus, withPassword])
  const browserError = getBrowserError(error)
  const expired =
    code === AuthErrorCode.PASSKEY_CONFIRMATION_EXPIRED ||
    (flow &&
      code === AuthErrorCode.AUTH_CONTEXT_CHANGED &&
      Date.parse(flow.expiresAt) <= proofErrorAt)
  const restartCreation =
    readyToCreate && (browserError || expired || code === AuthErrorCode.STEP_UP_REQUIRED)
  const unknown = !!error && (status === undefined || status >= 500)
  const checkList = (readyToCreate || value.kind === 'revoke') && unknown && !browserError
  const stopped = checkList || (readyToCreate && !!error)
  const shownError = expired
    ? errors('PASSKEY_CONFIRMATION_EXPIRED')
    : restartCreation && !browserError
      ? t('confirmBeforeAdd')
      : undefined
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending && !proofPending) onClose()
      }}
    >
      <DialogContent
        closeLabel={common('close')}
        finalFocus={finalFocus}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto overflow-x-hidden sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="pr-6">
            {flow ? mfa('title') : t(readyToCreate ? 'createKey' : action)}
          </DialogTitle>
          {flow ? (
            <DialogDescription>{mfa('verifyDescription')}</DialogDescription>
          ) : (
            value.kind === 'add' && (
              <DialogDescription>
                {t(readyToCreate ? 'storageHelp' : 'confirmBeforeAdd')}
              </DialogDescription>
            )
          )}
        </DialogHeader>
        {flow ? (
          <>
            {shownError ? <p role="alert">{shownError}</p> : <ApiErrorAlert error={error} />}
            {expired || status === 401 || status === 403 || status === 409 ? (
              <DialogFooter>
                <Button variant="outline" onClick={onClose}>
                  {t('cancel')}
                </Button>
                {expired && <Button onClick={onRestart}>{t('restartConfirmation')}</Button>}
              </DialogFooter>
            ) : (
              <ConsoleStepUpProof
                pending={proofPending}
                unknown={unknown || flow.requiredProofs.length === 0}
                onSubmit={onProof}
                onClose={onClose}
              />
            )}
          </>
        ) : (
          <Form {...form}>
            <form
              method="post"
              noValidate
              className="space-y-4"
              onSubmit={form.handleSubmit((data) => {
                if (pending || !canSubmit || stopped) return
                if (readyToCreate || value.kind === 'password') onSave(value)
                else if (value.kind === 'rename') onSave({ ...value, name: data.name })
                else if (value.kind === 'add')
                  onSave({ ...value, name: data.name, password: withPassword ? data.password : '' })
                else
                  onSave({
                    ...value,
                    endSessions: data.endSessions,
                    password: withPassword ? data.password : '',
                  })
              })}
            >
              {browserError || shownError ? (
                <p role="alert" className="text-destructive">
                  {shownError ?? (browserError && t(browserError))}
                </p>
              ) : (
                <ApiErrorAlert error={wrongPassword ? undefined : error} />
              )}
              {confirmed && !readyToCreate && (
                <p role="status">
                  {t(withPassword ? 'confirmPasswordAfterFactor' : 'confirmKeyAfterFactor')}
                </p>
              )}
              {checkList && <p role="status">{t('checkListAfterError')}</p>}
              {readyToCreate && value.kind === 'add' ? (
                <p className="wrap-anywhere font-medium">{value.name}</p>
              ) : value.kind === 'password' ? (
                <p>{t('firstPasswordWarning')}</p>
              ) : value.kind === 'revoke' ? (
                <p className="wrap-anywhere">{t('revokeWarning', { name: value.name })}</p>
              ) : (
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t(value.kind === 'add' ? 'keyName' : 'name')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          maxLength={64}
                          disabled={pending}
                          placeholder={value.kind === 'add' ? t('nameExample') : undefined}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              {!readyToCreate && needsProof && (
                <div className="space-y-3">
                  {canUseKey && hasPassword && (
                    <fieldset className="space-y-2">
                      <legend className="mb-1 font-medium">{t('confirmMethod')}</legend>
                      {(['password', 'key'] as const).map((method) => (
                        <label key={method} className="flex min-h-9 items-center gap-2">
                          <input
                            type="radio"
                            name={methodGroup}
                            value={method}
                            checked={value.method === method}
                            onChange={() => {
                              resetField('password')
                              onChange({ ...value, method, password: '' })
                            }}
                            disabled={pending}
                          />
                          {t(method === 'password' ? 'accountPassword' : 'existingKey')}
                        </label>
                      ))}
                    </fieldset>
                  )}
                  {value.method === 'key' && canUseKey && (
                    <p className="text-muted-foreground">
                      {t(value.kind === 'add' ? 'twoPrompts' : 'confirmWithOtherKey')}
                    </p>
                  )}
                  {withPassword && (
                    <FormField
                      control={form.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('password')}</FormLabel>
                          <FormControl>
                            <PasswordInput
                              {...field}
                              disabled={pending}
                              autoComplete="current-password"
                              showLabel={common('showPassword')}
                              hideLabel={common('hidePassword')}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>
              )}
              {value.kind === 'revoke' && (
                <FormField
                  control={form.control}
                  name="endSessions"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2 space-y-0">
                      <FormControl>
                        <Checkbox
                          name={field.name}
                          ref={field.ref}
                          checked={field.value}
                          disabled={pending}
                          onCheckedChange={field.onChange}
                          onBlur={field.onBlur}
                        />
                      </FormControl>
                      <FormLabel>{t('endSessions')}</FormLabel>
                    </FormItem>
                  )}
                />
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
                  {t('cancel')}
                </Button>
                {restartCreation && (
                  <Button type="button" variant="ghost" onClick={onRestart} disabled={pending}>
                    {t('restartConfirmation')}
                  </Button>
                )}
                {!stopped && (
                  <Button
                    ref={primary}
                    type="submit"
                    variant={value.kind === 'revoke' ? 'destructive' : 'default'}
                    disabled={pending || !canSubmit}
                  >
                    {t(
                      value.kind === 'add'
                        ? readyToCreate
                          ? 'createKey'
                          : 'confirmIdentity'
                        : action
                    )}
                  </Button>
                )}
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  )
}

function getBrowserError(error: unknown): 'alreadyInManager' | 'deviceDidNotConfirm' | undefined {
  if (!(error instanceof Error)) return
  const code = 'code' in error ? error.code : undefined
  if (code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') return 'alreadyInManager'
  if (error.name === 'WebAuthnError' || error.name === 'NotAllowedError')
    return 'deviceDidNotConfirm'
}
