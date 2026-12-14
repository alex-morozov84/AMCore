'use client'

import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'

import { Card, CardContent, CardHeader } from '@/shared/ui/card'
import { Skeleton } from '@/shared/ui/skeleton'

export const PasskeyMailCompletion = dynamic(
  () => import('./passkey-mail-completion').then((module) => module.PasskeyMailCompletion),
  { loading: CompletionLoading }
)

function CompletionLoading() {
  const t = useTranslations('common')
  return (
    <Card role="status" aria-busy="true" className="w-full max-w-md">
      <span className="sr-only">{t('loading')}</span>
      <CardHeader className="items-center">
        <Skeleton className="h-8 w-40" />
      </CardHeader>
      <CardContent className="space-y-4">
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-10 w-40" />
      </CardContent>
    </Card>
  )
}
