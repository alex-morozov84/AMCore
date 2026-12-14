'use client'

import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { type StepUpInput, stepUpSchema } from '@amcore/shared'

import { useLocalizedForm } from '@/shared/hooks'
import {
  consolePasskeyChoice,
  type ConsoleStepUpInput,
  type StepUpPhase,
} from '@/shared/lib/console-step-up-mutation'
import { supportsPasskeys } from '@/shared/lib/passkey-browser'
import { usePasskeyFeature } from '@/shared/lib/passkey-feature'

import { Button } from './button'
import { ConsoleStepUpProof } from './console-step-up-proof'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './dialog'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from './form'
import { PasswordInput } from './password-input'

interface ConsoleStepUpDialogProps {
  phase: StepUpPhase
  isSubmitting: boolean
  onSubmit: (input: ConsoleStepUpInput) => void
  onClose: () => void
}

/**
 * ADR-037 step-up re-entry, opened by any Console destructive-action flow
 * on `STEP_UP_REQUIRED` (originally `console-user-role`'s role change; also
 * used by admin session revoke). The frontend cannot know in advance
 * whether an account has a password (OAuth-only accounts do not), so this
 * dialog always renders the form; a `STEP_UP_METHOD_UNAVAILABLE`/repeat-
 * `STEP_UP_REQUIRED` response is "terminal" — resubmitting the same
 * password cannot fix it, so the form is replaced with the error and a
 * close action instead of inviting another attempt.
 */
export function ConsoleStepUpDialog({
  phase,
  isSubmitting,
  onSubmit,
  onClose,
}: ConsoleStepUpDialogProps) {
  const t = useTranslations('console')
  const passkeys = usePasskeyFeature() && supportsPasskeys()
  const [method, setMethod] = useState<'password' | 'key'>('password')
  const methodGroup = useId()
  const tCommon = useTranslations('common')
  const tMfa = useTranslations('accountMfa')
  const form = useLocalizedForm<StepUpInput>(stepUpSchema, { defaultValues: { password: '' } })
  const open = phase.kind !== 'closed'
  const terminal = phase.kind === 'error' && phase.terminal
  const keySelected = passkeys && method === 'key'
  const invalidPassword = phase.kind === 'error' && phase.invalidPassword && !keySelected
  const { setError } = form
  const errors = useTranslations('errors')
  useEffect(() => {
    if (invalidPassword && !isSubmitting)
      setError(
        'password',
        {
          type: 'server',
          message: errors('PASSKEY_CONFIRMATION_PASSWORD_INVALID'),
        },
        { shouldFocus: true }
      )
  }, [errors, invalidPassword, isSubmitting, setError])

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          form.reset()
          setMethod('password')
          onClose()
        }
      }}
    >
      <DialogContent closeLabel={tCommon('close')}>
        <DialogHeader>
          <DialogTitle>
            {phase.kind === 'proof'
              ? tMfa('title')
              : t(passkeys ? 'stepUpIdentityTitle' : 'stepUpTitle')}
          </DialogTitle>
          <DialogDescription>
            {phase.kind === 'proof'
              ? tMfa('verifyDescription')
              : t(passkeys ? 'stepUpIdentityDescription' : 'stepUpDescription')}
          </DialogDescription>
        </DialogHeader>
        {((phase.kind === 'error' && !invalidPassword) ||
          (phase.kind === 'proof' && phase.message)) && (
          <p role="alert" className="text-sm text-destructive">
            {phase.message}
          </p>
        )}
        {phase.kind === 'proof' ? (
          <ConsoleStepUpProof
            pending={isSubmitting}
            unknown={phase.unknown}
            onSubmit={onSubmit}
            onClose={onClose}
          />
        ) : terminal ? (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {tCommon('cancel')}
            </Button>
          </DialogFooter>
        ) : (
          <Form {...form}>
            {passkeys && (
              <fieldset disabled={isSubmitting} className="space-y-2">
                <legend className="mb-1 text-sm font-medium">{t('stepUpMethod')}</legend>
                {(['password', 'key'] as const).map((choice) => (
                  <label key={choice} className="flex min-h-9 items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name={methodGroup}
                      checked={method === choice}
                      onChange={() => {
                        form.reset()
                        setMethod(choice)
                      }}
                    />
                    {t(choice === 'key' ? 'passkeyConfirm' : 'loginPassword')}
                  </label>
                ))}
              </fieldset>
            )}
            <form
              method="post"
              onSubmit={(event) => {
                if (keySelected) {
                  event.preventDefault()
                  if (!isSubmitting) onSubmit(consolePasskeyChoice)
                } else
                  void form.handleSubmit((data) => {
                    if (isSubmitting) return
                    form.reset()
                    onSubmit(data.password)
                  })(event)
              }}
              noValidate
              className="space-y-4"
            >
              {!keySelected && (
                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {t(passkeys ? 'stepUpAccountPassword' : 'loginPassword')}
                      </FormLabel>
                      <FormControl>
                        <PasswordInput
                          showLabel={tCommon('showPassword')}
                          hideLabel={tCommon('hidePassword')}
                          autoComplete="current-password"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    form.reset()
                    setMethod('password')
                    onClose()
                  }}
                  disabled={isSubmitting}
                >
                  {tCommon('cancel')}
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  {t(keySelected ? 'passkeyConfirm' : 'stepUpSubmit')}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  )
}
