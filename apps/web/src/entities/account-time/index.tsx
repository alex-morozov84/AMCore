'use client'

import type { PropsWithChildren } from 'react'
import { useTranslations } from 'next-intl'

import type { QueryOwner } from '@/shared/api/query-session'
import { ConsoleTimeZoneProvider } from '@/shared/lib/console-time-zone'

import { type Source, useTimePreference } from './time-mode'

type Props = PropsWithChildren<{ owner: QueryOwner | null; source: Source }>

export function AccountTime({ owner, source, children }: Props) {
  const value = useTimePreference(owner, source)
  const t = useTranslations('common')
  const fallback =
    (!owner && source === 'invite') ||
    (value.status && (!value.mode || (value.mode === 'local' && !value.browserZone)))
  return (
    <ConsoleTimeZoneProvider value={value}>
      {fallback && (
        <p role="status" className="bg-card p-2 text-center text-sm text-card-foreground">
          {t('timeFallback')}
        </p>
      )}
      {children}
    </ConsoleTimeZoneProvider>
  )
}
