'use client'

import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'

import { Skeleton } from '@/shared/ui/skeleton'

export const PasskeySignup = dynamic(
  () => import('./passkey-signup').then((module) => module.PasskeySignup),
  { loading: SignupLoading }
)

function SignupLoading() {
  const t = useTranslations('common')
  return (
    <div role="status" aria-busy="true" className="space-y-4">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  )
}
