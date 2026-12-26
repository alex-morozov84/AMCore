'use client'

import { useInstantText } from '@/shared/ui/timestamp'

export function AuditTimestamp({ value, inline = false }: { value: string; inline?: boolean }) {
  const format = useInstantText()
  return (
    <time
      dateTime={value}
      className={inline ? 'tabular-nums' : 'flex flex-col leading-tight tabular-nums'}
    >
      <span>{format(value, { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>{' '}
      <span className={inline ? '' : 'mt-1 text-xs text-muted-foreground'}>
        {format(value, { timeStyle: 'medium' })}
      </span>
    </time>
  )
}
