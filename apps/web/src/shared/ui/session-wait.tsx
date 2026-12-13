'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'

import {
  readSessionChange,
  subscribeToPortalSessionMarker,
} from '@/shared/api/portal-session-marker'
import { currentUserKey } from '@/shared/api/query-session'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'
import { endSessionWait, getSessionConfirmation, startSessionWait } from '@/shared/lib/session-wait'

import { PrimaryUnavailableFallback } from './primary-unavailable-fallback'

interface Refusal {
  response: string | Error
  seconds?: number
  retry?: () => void
}

export function SessionWait({ response, seconds, retry }: Refusal) {
  const client = useQueryClient()
  const router = useRouteProgressRouter()
  const t = useTranslations('common')
  const [view, setView] = useState<
    'hidden' | 'waiting' | 'manual' | 'ready' | 'sending' | 'expired'
  >((seconds ?? 1) > 5 ? 'manual' : 'waiting')
  const [wait, setWait] = useState(Math.max(1, seconds ?? 1))
  const send = useRef<() => void>(() => {})
  const dispatch = useRef<() => void>(() => {})
  useLayoutEffect(() => {
    dispatch.current = retry ?? (() => router.refresh())
  }, [retry, router])

  useEffect(() => {
    const { episode, current } = startSessionWait(client, response, seconds ?? 1)
    const query = client.getQueryCache().find({ queryKey: currentUserKey, exact: true })
    let timer: ReturnType<typeof setTimeout>
    let sent = false
    const page = typeof response === 'string'
    const changed = () => episode.marker !== readSessionChange()
    function attempt() {
      if (sent || !current() || Date.now() < episode.until) return
      if (
        !page &&
        (episode.page ||
          (getSessionConfirmation(client)?.response !== response &&
            query !== client.getQueryCache().find({ queryKey: currentUserKey, exact: true })))
      )
        return
      sent = true
      episode.attempted = true
      setView('sending')
      timer = setTimeout(() => setView('expired'), 10_000)
      dispatch.current()
    }
    function wake() {
      if (sent) return
      clearTimeout(timer)
      if (!page && episode.page) return setView('hidden')
      const remaining = episode.until - Date.now()
      const automatic = !episode.attempted && !episode.manual
      if (remaining > 0) {
        setWait(Math.ceil(remaining / 1000))
        setView(automatic ? 'waiting' : 'manual')
        timer = setTimeout(wake, remaining)
        return
      }
      if (
        automatic &&
        !episode.attempted &&
        remaining >= -1000 &&
        navigator.onLine &&
        !document.hidden
      )
        attempt()
      else setView('ready')
    }
    send.current = attempt
    const mount = Symbol()
    if (page) {
      episode.mount = mount
      episode.onPage = wake
      episode.onBrowser?.()
    } else {
      episode.onBrowser = wake
      episode.onPage?.()
    }
    wake()
    const unsubscribe = subscribeToPortalSessionMarker(() => {
      if (changed()) {
        clearTimeout(timer)
        endSessionWait(client)
        if (page) window.location.reload()
      }
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
      if (!page) {
        if (episode.onBrowser === wake) episode.onBrowser = undefined
        return
      }
      // A replacement fallback mounts before this microtask. Preserve its budget.
      queueMicrotask(() => {
        if (!current() || episode.mount !== mount) return
        episode.page = undefined
        episode.mount = undefined
        episode.onPage = undefined
        if (episode.onBrowser) episode.onBrowser()
        else if (Date.now() >= episode.until) endSessionWait(client)
      })
    }
  }, [client, response, seconds])

  if (view === 'hidden') return null
  if (view === 'waiting' || view === 'sending') {
    return (
      <p role="status">
        {view === 'sending' ? t('loading') : t('sessionRetry', { seconds: wait })}
      </p>
    )
  }
  return (
    <PrimaryUnavailableFallback
      reason="rate-limited"
      retryAfterMs={view === 'manual' ? wait * 1000 : undefined}
      retryDisabled={view === 'manual'}
      onRetry={view === 'expired' ? () => window.location.reload() : () => send.current()}
    />
  )
}
