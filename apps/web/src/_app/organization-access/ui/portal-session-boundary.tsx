'use client'

import { type ReactNode, startTransition, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'

import { ApiRequestError, authApi } from '@/shared/api'
import {
  readSessionChange,
  subscribeToPortalSessionMarker,
} from '@/shared/api/portal-session-marker'
import { currentUserKey, publishCurrentUser, queryOwner } from '@/shared/api/query-session'
import { readSession } from '@/shared/api/session-read'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'
import { endSessionWait } from '@/shared/lib/session-wait'
import { Button } from '@/shared/ui/button'
import { SessionWait } from '@/shared/ui/session-wait'

export function PortalSessionBoundary({
  children,
  loginHref = '/login',
}: {
  children: ReactNode
  loginHref?: string
}) {
  const client = useQueryClient()
  const router = useRouteProgressRouter()
  const t = useTranslations('common')
  const [state, setState] = useState<'ready' | 'checking' | 'failed'>('ready')
  const [limited, setLimited] = useState<ApiRequestError>()
  const retry = useRef<() => void>(() => {})

  useLayoutEffect(() => {
    let observed = readSessionChange()
    let pending: AbortController | undefined

    async function confirm(marker: ReturnType<typeof readSessionChange>) {
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      const current = () => !controller.signal.aborted && marker === readSessionChange()

      if (!(await publishCurrentUser(client, { user: null }, current))) return
      try {
        const envelope = await readSession(controller.signal, authApi.getMe)
        if (!current()) return
        if (!queryOwner(envelope)) return router.replace(loginHref)
        if (!(await publishCurrentUser(client, envelope, current))) return
        endSessionWait(client)
        startTransition(() => {
          router.refresh()
          setState('ready')
        })
      } catch (error) {
        if (!current()) return
        if (error instanceof ApiRequestError && error.status === 401) {
          router.replace(loginHref)
        } else {
          setLimited(error instanceof ApiRequestError && error.status === 429 ? error : undefined)
          setState('failed')
        }
      }
    }

    function check(force = false) {
      const marker = readSessionChange()
      if (!force && marker !== undefined && marker === observed) return
      observed = marker
      // Commit the visibility change before the browser paints the returning tab.
      flushSync(() => setState('checking'))
      void confirm(marker)
    }

    retry.current = () => check(true)
    const unsubscribe = subscribeToPortalSessionMarker(check)
    const cached = client.getQueryState(currentUserKey)
    if (cached?.data !== undefined || cached?.fetchStatus === 'fetching') {
      // A shared cache can predate this subscription. Verify it even if the
      // current marker has already changed before mounting this boundary.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Hide cached private content before paint.
      setState('checking')
      void confirm(observed)
    }
    return () => {
      pending?.abort()
      unsubscribe()
    }
  }, [client, loginHref, router])

  if (state === 'ready') return children
  if (limited && state === 'failed')
    return (
      <SessionWait
        response={limited}
        seconds={limited.retryAfterSeconds}
        retry={() => retry.current()}
      />
    )
  if (state === 'checking') return <p role="status">{t('loading')}</p>
  return (
    <div>
      <p role="alert">{t('error')}</p>
      <Button onClick={() => retry.current()}>{t('retry')}</Button>
    </div>
  )
}
