'use client'

import { useContext, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { useCurrentUser } from '@/entities/user'
import { getRetryAfterMs } from '@/shared/api/errors'
import { getErrorStatus } from '@/shared/api/errors'
import { readSessionChange } from '@/shared/api/portal-session-marker'
import { captureQuerySession } from '@/shared/api/query-session'
import { sessionReadLimited } from '@/shared/api/session-read'
import { SessionReadScope } from '@/shared/api/session-read-scope'
import { endSessionWait } from '@/shared/lib/session-wait'
import { SessionWait } from '@/shared/ui/session-wait'

export function SessionBanner() {
  const client = useQueryClient()
  const me = useCurrentUser()
  const endSession = useContext(SessionReadScope)
  useEffect(() => {
    if (me.isSuccess) endSessionWait(client, true)
  }, [client, me.isSuccess])
  if (!me.error || !sessionReadLimited(client)) return null
  return (
    <div className="mb-4 empty:hidden">
      <SessionWait
        response={me.error}
        seconds={(getRetryAfterMs(me.error) ?? 1000) / 1000}
        retry={async () => {
          if (!sessionReadLimited(client)) return
          const { query } = captureQuerySession(client)
          const marker = readSessionChange()
          const { error, data } = await me.refetch({ cancelRefetch: false })
          if (query !== captureQuerySession(client).query || marker !== readSessionChange()) return
          if (getErrorStatus(error) === 401 || data?.user === null) endSession?.()
        }}
      />
    </div>
  )
}
