'use client'

import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'

import { Card, CardContent, CardHeader } from '@/shared/ui/card'
import { Skeleton } from '@/shared/ui/skeleton'

export const PasskeySettings = dynamic(
  () => import('./passkey-settings').then((module) => module.PasskeySettings),
  { loading: SettingsLoading }
)

export const PortalPasskeySuggestion = dynamic(() =>
  import('./portal-passkey-suggestion').then((module) => module.PortalPasskeySuggestion)
)

function SettingsLoading() {
  const t = useTranslations('common')
  return (
    <Card role="status" aria-busy="true">
      <span className="sr-only">{t('loading')}</span>
      <CardHeader>
        <Skeleton className="h-6 w-40" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-16 w-full" />
      </CardContent>
    </Card>
  )
}
