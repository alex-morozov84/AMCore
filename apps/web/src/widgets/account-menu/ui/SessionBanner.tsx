'use client'

import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { useCurrentUser } from '@/entities/user'
import { getRetryAfterMs } from '@/shared/api/errors'
import { queryOwner } from '@/shared/api/query-session'
import { sessionReadLimited } from '@/shared/api/session-read'
import { endSessionWait } from '@/shared/lib/session-wait'
import { SessionWait } from '@/shared/ui/session-wait'

export function SessionBanner() {
  const client = useQueryClient()
  const me = useCurrentUser()
  useEffect(() => {
    if (queryOwner(me.data)) endSessionWait(client, true)
  }, [client, me.data])
  if (!me.error || !sessionReadLimited(client)) return null
  return (
    <div className="mb-4 empty:hidden">
      <SessionWait
        response={me.error}
        seconds={(getRetryAfterMs(me.error) ?? 1000) / 1000}
        retry={async () => {
          if (!sessionReadLimited(client)) return
          await me.refetch({ cancelRefetch: false })
        }}
      />
    </div>
  )
}
