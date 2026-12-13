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
import { endSessionWait, startSessionWait } from '@/shared/lib/session-wait'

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
          query !== client.getQueryCache().find({ queryKey: currentUserKey, exact: true }))
      )
        return
      sent = true
      episode.attempted = true
      setView('sending')
      timer = setTimeout(() => setView('expired'), 10_000)
      dispatch.current()
    }
    const automatic = !episode.attempted && (seconds ?? 1) <= 5
    function wake() {
      clearTimeout(timer)
      if (!page && episode.page) return setView('hidden')
      const remaining = episode.until - Date.now()
      if (remaining > 0) {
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
    // A replacement refusal can arrive at the same mounted boundary.

    setView(automatic ? 'waiting' : 'manual')
    send.current = attempt
    if (!page) episode.resume = wake
    else {
      const notify = episode.resume
      notify?.()
    }
    const mount = Symbol()
    if (page) episode.mount = mount
    timer = setTimeout(wake, Math.max(0, episode.until - Date.now()))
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
        if (episode.resume === wake) episode.resume = undefined
        return
      }
      // A replacement fallback mounts before this microtask. Preserve its budget.
      queueMicrotask(() => {
        if (!current() || episode.mount !== mount) return
        episode.page = undefined
        episode.mount = undefined
        if (episode.resume) episode.resume()
        else if (Date.now() >= episode.until) endSessionWait(client)
      })
    }
  }, [client, response, seconds])

  if (view === 'hidden') return null
  if (view === 'waiting' || view === 'sending') {
    return (
      <p role="status">
        {view === 'sending'
          ? t('loading')
          : t('sessionRetry', { seconds: Math.max(1, seconds ?? 1) })}
      </p>
    )
  }
  return (
    <PrimaryUnavailableFallback
      reason="rate-limited"
      retryAfterMs={view === 'manual' ? (seconds ?? 1) * 1000 : undefined}
      retryDisabled={view === 'manual'}
      onRetry={view === 'expired' ? () => window.location.reload() : () => send.current()}
    />
  )
}
