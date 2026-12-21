'use client'

import { useLocale, useTranslations } from 'next-intl'
import { registerSchema } from '@amcore/shared'

import { startBrowserSignIn } from '@/shared/api/auth-api'
import { apiClient } from '@/shared/api/http-client'
import { useFormMutation, useLocalizedForm } from '@/shared/hooks'
import { BrowserPreparationNotice } from '@/shared/ui/active-browser-session'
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
    mutationFn: async (input: { email: string; name?: string }) => {
      await startBrowserSignIn('/auth', { intent: 'register' })
      return apiClient.post('/auth/passkeys', {
        action: 'requestSignup',
        input: { ...input, locale },
      })
    },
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
        <BrowserPreparationNotice error={request.error} registration />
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
