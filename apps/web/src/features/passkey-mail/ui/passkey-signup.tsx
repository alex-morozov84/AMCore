'use client'

import { useLocale, useTranslations } from 'next-intl'
import { registerSchema } from '@amcore/shared'

import { apiClient } from '@/shared/api/http-client'
import { useFormMutation, useLocalizedForm } from '@/shared/hooks'
import { ApiErrorAlert } from '@/shared/ui/api-error-alert'
import { Button } from '@/shared/ui/button'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/shared/ui/form'
import { Input } from '@/shared/ui/input'

const signupFields = registerSchema.pick({ email: true, name: true })

export function PasskeySignup() {
  const t = useTranslations('passkeys')
  const locale = useLocale()
  const form = useLocalizedForm(signupFields, { defaultValues: { email: '', name: '' } })
  const request = useFormMutation({
    setError: form.setError,
    retry: false,
    mutationFn: (input: { email: string; name?: string }) =>
      apiClient.post('/auth/passkeys', { action: 'requestSignup', input: { ...input, locale } }),
  })

  if (request.isSuccess) return <p role="status">{t('checkEmail')}</p>
  return (
    <Form {...form}>
      <form
        method="post"
        noValidate
        className="space-y-4"
        onSubmit={form.handleSubmit((data) => {
          if (!request.isPending) request.mutate(data)
        })}
      >
        <ApiErrorAlert error={request.error} />
        <p className="text-sm text-muted-foreground">{t('signupEmailNext')}</p>
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('accountName')}</FormLabel>
              <FormControl>
                <Input {...field} autoComplete="name" disabled={request.isPending} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('email')}</FormLabel>
              <FormControl>
                <Input {...field} type="email" autoComplete="email" disabled={request.isPending} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" className="w-full" disabled={request.isPending}>
          {t('sendLink')}
        </Button>
      </form>
    </Form>
  )
}
