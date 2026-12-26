'use client'

import { type ReactNode, useEffect, useEffectEvent } from 'react'
import { useTranslations } from 'next-intl'

import { useCurrentUser, useTimePreference } from '@/entities/user'
import { type QueryOwner, queryOwner } from '@/shared/api/query-session'
import { ConsoleTimeZoneProvider, useTimeZone } from '@/shared/lib/console-time-zone'
import { zoneOffset } from '@/shared/lib/console-time-zone/preference'
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from '@/shared/ui/dropdown-menu'
import { toast } from '@/shared/ui/toast'

export function PortalTime({ children }: { children: ReactNode }) {
  const me = useCurrentUser()
  return (
    <AccountTime source="product" owner={queryOwner(me.data)}>
      {children}
    </AccountTime>
  )
}

export function AccountTime({
  owner,
  source,
  children,
}: {
  owner: QueryOwner | null
  source: 'console' | 'product' | 'invite'
  children: ReactNode
}) {
  const value = useTimePreference(owner, source)
  return <ConsoleTimeZoneProvider value={value}>{children}</ConsoleTimeZoneProvider>
}

export function TimeBadge() {
  const t = useTranslations('timeMode')
  const { mode, zone, ready } = useTimeZone()
  return (
    <span className="text-xs tabular-nums whitespace-nowrap">
      {!ready || mode === 'utc' ? t('utc') : t('offset', { offset: zoneOffset(zone) })}
    </span>
  )
}

export function TimeMenu() {
  const t = useTranslations('timeMode')
  const { browserZone, mode, status, setMode, refresh, ready, syncZone } = useTimeZone()
  const opened = useEffectEvent(() => syncZone?.())
  useEffect(() => {
    opened()
  }, [])
  const retry = status === 'failed' || status === 'unknown' || status === 'unavailable'
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel>{t('title')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          aria-label={t('title')}
          value={ready ? mode : ''}
          onValueChange={(v) => {
            if (v === 'local' || v === 'utc')
              setMode?.(v, () => toast.add({ type: 'success', title: t('saved') }))
          }}
        >
          <DropdownMenuRadioItem
            className="min-h-11"
            closeOnClick={false}
            disabled={!setMode || !browserZone}
            value="local"
          >
            <span>
              {t('local')}
              <span className="block text-xs text-muted-foreground wrap-anywhere">
                {browserZone && t('zone', { zone: browserZone, offset: zoneOffset(browserZone) })}
              </span>
            </span>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem
            className="min-h-11"
            closeOnClick={false}
            disabled={!setMode}
            value="utc"
          >
            {t('utc')}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <span role="status" className="block max-w-60 px-2 text-xs text-muted-foreground">
          {status ? t(status) : !ready ? t('loading') : null}
        </span>
        {retry && (
          <DropdownMenuItem
            closeOnClick={false}
            onClick={(event) => {
              event.currentTarget
                .closest('[role="menu"]')
                ?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')
                ?.focus()
              refresh?.()
            }}
          >
            {t('check')}
          </DropdownMenuItem>
        )}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
    </>
  )
}
