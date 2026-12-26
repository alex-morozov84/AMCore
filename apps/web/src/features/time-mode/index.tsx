'use client'

import { type ReactNode, useEffect, useEffectEvent, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'

import { AccountTime } from '@/entities/account-time'
import { useCurrentUser } from '@/entities/user'
import { queryOwner } from '@/shared/api/query-session'
import { useRetryDeadline } from '@/shared/hooks/use-retry-deadline'
import { useTimeZone } from '@/shared/lib/console-time-zone'
import { zoneOffset } from '@/shared/lib/console-time-zone/preference'
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from '@/shared/ui/dropdown-menu'
import { useInstantText } from '@/shared/ui/timestamp'
import { toast } from '@/shared/ui/toast'

export function PortalTime({ children }: { children: ReactNode }) {
  const me = useCurrentUser()
  return (
    <AccountTime source="product" owner={queryOwner(me.data)}>
      {children}
    </AccountTime>
  )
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
  const { browserZone, mode, status, setMode, refresh, ready, syncZone, retryAt } = useTimeZone()
  const paused = useRetryDeadline(retryAt)
  const format = useInstantText()
  const opened = useEffectEvent(() => syncZone?.())
  useEffect(() => {
    opened()
  }, [])
  const [group, setGroup] = useState<HTMLElement | null>(null)
  const outside = group?.closest('[role="menu"]')?.parentElement
  const message = (
    <>
      {status ? t(status) : !ready ? t('loading') : null}
      {paused && retryAt ? (
        <span className="block">
          {t('retryAt', { time: format(retryAt, { timeStyle: 'medium' }) })}
        </span>
      ) : null}
    </>
  )
  const retry = status === 'failed' || status === 'unknown' || status === 'unavailable'
  return (
    <>
      <DropdownMenuSeparator />
      {outside &&
        createPortal(
          <span role="status" className="sr-only">
            {message}
          </span>,
          outside
        )}
      <DropdownMenuGroup ref={setGroup}>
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
            disabled={paused || !setMode || !browserZone}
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
            disabled={paused || !setMode}
            value="utc"
          >
            {t('utc')}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <span className="block max-w-60 px-2 text-xs text-muted-foreground">{message}</span>
        {retry && (
          <DropdownMenuItem
            closeOnClick={false}
            disabled={paused}
            onClick={() => {
              const selected = group?.querySelector<HTMLElement>('[aria-checked="true"]')
              const profile = outside?.querySelector<HTMLElement>('[role="menuitem"]')
              ;(selected ?? profile)?.focus()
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
