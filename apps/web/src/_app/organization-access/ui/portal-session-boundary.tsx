'use client'

import { type ReactNode, startTransition, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'

import { ApiRequestError, authApi } from '@/shared/api'
import {
  readPortalSessionMarker,
  subscribeToPortalSessionMarker,
} from '@/shared/api/portal-session-marker'
import { currentUserKey, publishCurrentUser, queryOwner } from '@/shared/api/query-session'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'
import { Button } from '@/shared/ui/button'

export function PortalSessionBoundary({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const router = useRouteProgressRouter()
  const t = useTranslations('common')
  const [state, setState] = useState<'ready' | 'checking' | 'failed'>('ready')
  const retry = useRef<() => void>(() => {})

  useLayoutEffect(() => {
    let observed = readPortalSessionMarker()
    let pending: AbortController | undefined

    async function confirm(marker: ReturnType<typeof readPortalSessionMarker>) {
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      const current = () => !controller.signal.aborted && marker === readPortalSessionMarker()

      if (!(await publishCurrentUser(client, { user: null }, current))) return
      try {
        const envelope = await authApi.getMe(controller.signal)
        if (!current()) return
        if (!queryOwner(envelope)) return router.replace('/login')
        if (!(await publishCurrentUser(client, envelope, current))) return
        startTransition(() => {
          router.refresh()
          setState('ready')
        })
      } catch (error) {
        if (!current()) return
        if (error instanceof ApiRequestError && error.status === 401) {
          router.replace('/login')
        } else {
          setState('failed')
        }
      }
    }

    function check(force = false) {
      const marker = readPortalSessionMarker()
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
  }, [client, router])

  if (state === 'ready') return children
  if (state === 'checking') return <p role="status">{t('loading')}</p>
  return (
    <div>
      <p role="alert">{t('error')}</p>
      <Button onClick={() => retry.current()}>{t('retry')}</Button>
    </div>
  )
}
