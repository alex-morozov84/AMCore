'use client'

import { useCallback } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { z } from 'zod'

import { useTimeZone } from '@/shared/lib/console-time-zone'
import {
  formatConsoleDate,
  formatConsoleTime,
  formatInstant,
  type InstantFormat,
} from '@/shared/lib/format-console-date-time'

const instant = z.iso.datetime({ offset: true })

/** Callers keep their existing locale format. The account supplies the default zone. */
export function useInstantText() {
  const format = useFormatter()
  const { zone, hydrated } = useTimeZone()
  const t = useTranslations('common')
  return useCallback(
    (value: string | number, options: InstantFormat) => {
      const date = new Date(value)
      if (
        (typeof value === 'string' && !instant.safeParse(value).success) ||
        !Number.isFinite(+date)
      )
        return t('invalidTime')
      if (!hydrated) {
        const iso = date.toISOString()
        if (options === 'short') return iso.slice(0, 10)
        if (typeof options !== 'string') {
          if (!options.timeStyle && !options.hour) return iso.slice(0, 10)
          if (!options.dateStyle && !options.day)
            return iso.slice(11, options.second || options.timeStyle === 'medium' ? 19 : 16)
        }
        return iso.slice(0, 16).replace('T', ' ')
      }
      return formatInstant(format, date, options, zone)
    },
    [format, hydrated, t, zone]
  )
}

export function Timestamp({
  value,
  variant = 'stacked',
  seconds = false,
  timeZone,
}: {
  value: string
  variant?: 'stacked' | 'date' | 'inline'
  seconds?: boolean
  timeZone?: string
}) {
  const format = useFormatter()
  const t = useTranslations('common')
  const { zone, hydrated } = useTimeZone()
  const date = new Date(value)
  if (!instant.safeParse(value).success || !Number.isFinite(+date))
    return <span>{t('invalidTime')}</span>
  const displayZone = timeZone ?? zone
  const iso = hydrated ? null : date.toISOString()
  return (
    <time
      dateTime={value}
      className={
        variant === 'stacked' ? 'flex flex-col leading-tight tabular-nums' : 'tabular-nums'
      }
    >
      <span>{iso ? iso.slice(0, 10) : formatConsoleDate(format, date, displayZone)}</span>
      {variant !== 'date' && (
        <>
          {variant === 'inline' ? ', ' : null}
          <span className={variant === 'stacked' ? 'mt-1 text-xs text-muted-foreground' : ''}>
            {iso
              ? iso.slice(11, seconds ? 19 : 16)
              : formatConsoleTime(format, date, { timeZone: displayZone, seconds })}
          </span>
        </>
      )}
    </time>
  )
}
