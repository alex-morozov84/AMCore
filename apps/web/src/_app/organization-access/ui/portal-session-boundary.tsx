'use client'

import {
  type ReactNode,
  startTransition,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { useTranslations } from 'next-intl'
import { CancelledError, useQueryClient } from '@tanstack/react-query'

import { ApiRequestError, authApi } from '@/shared/api'
import {
  captureQuerySession,
  currentUserKey,
  publishCurrentUser,
  queryOwner,
} from '@/shared/api/query-session'
import { readSessionChange, subscribeToSessionChange } from '@/shared/api/session-change'
import { readSession, sessionReadLimited } from '@/shared/api/session-read'
import { SessionReadScope } from '@/shared/api/session-read-scope'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'
import {
  endSessionWait,
  getSessionConfirmation,
  rememberSessionConfirmation,
} from '@/shared/lib/session-wait'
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
  const [limited, setLimited] = useState<ReturnType<typeof getSessionConfirmation>>()
  const retry = useRef<() => void>(() => {})

  const endSession = useCallback(() => {
    flushSync(() => setState('checking'))
    endSessionWait(client)
    client.clear()
    router.replace(loginHref)
  }, [client, loginHref, router])

  useLayoutEffect(() => {
    let observed = readSessionChange()
    let pending: AbortController | undefined

    async function confirm(marker: ReturnType<typeof readSessionChange>) {
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      const current = () => !controller.signal.aborted && marker === readSessionChange()

      try {
        if (!(await publishCurrentUser(client, { user: null }, current))) return
        const envelope = await readSession(controller.signal, authApi.getMe)
        if (!current()) return
        if (!queryOwner(envelope)) return endSession()
        if (!(await publishCurrentUser(client, envelope, current))) return
        endSessionWait(client, true)
        startTransition(() => {
          router.refresh()
          setState('ready')
        })
      } catch (error) {
        if (!current()) return
        if (error instanceof ApiRequestError && error.status === 401) {
          endSession()
        } else {
          if (error instanceof ApiRequestError && error.status === 429) {
            // Preserve a refusal across remount without retaining its response body.
            rememberSessionConfirmation(client, error.retryAfterSeconds)
          } else endSessionWait(client, true)
          setLimited(getSessionConfirmation(client))
          setState('failed')
        }
      } finally {
        if (pending === controller) pending = undefined
      }
    }

    function check(force = false) {
      const marker = readSessionChange()
      if (
        !force &&
        (getSessionConfirmation(client) || (marker !== undefined && marker === observed))
      )
        return
      observed = marker
      const refusal = client.getQueryState(currentUserKey)?.error
      if (
        !force &&
        marker === undefined &&
        refusal instanceof ApiRequestError &&
        refusal.status === 429
      ) {
        const wait = rememberSessionConfirmation(client, refusal.retryAfterSeconds, refusal)
        flushSync(() => {
          setLimited(wait)
          setState('failed')
        })
        return
      }
      // Commit the visibility change before the browser paints the returning tab.
      flushSync(() => setState('checking'))
      void confirm(marker)
    }

    retry.current = () => check(true)
    const unsubscribe = subscribeToSessionChange((returning) => {
      if (returning && observed !== undefined && readSessionChange() === observed) {
        if (!pending && !getSessionConfirmation(client)) {
          void client.refetchQueries(
            { queryKey: currentUserKey, exact: true, type: 'active' },
            { cancelRefetch: false }
          )
        }
        return
      }
      check()
    })
    const cached = client.getQueryState(currentUserKey)
    const refusal = getSessionConfirmation(client)
    if (refusal) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Keep earlier private content hidden.
      setLimited(refusal)
      setState('failed')
    } else if (cached?.data !== undefined || cached?.fetchStatus === 'fetching') {
      // A shared cache can predate this subscription. Verify it even if the
      // current marker has already changed before mounting this boundary.

      setState('checking')
      void confirm(observed)
    }
    return () => {
      pending?.abort()
      unsubscribe()
    }
  }, [client, endSession, router])

  if (state === 'ready') {
    const scope = {
      read: async (signal: AbortSignal) => {
        const marker = readSessionChange()
        const previous = client.getQueryData(currentUserKey)
        const query = captureQuerySession(client).query
        const current = () =>
          !signal.aborted &&
          marker === readSessionChange() &&
          query === captureQuerySession(client).query &&
          previous === client.getQueryData(currentUserKey)
        try {
          const result = await (previous === undefined
            ? readSession(signal, authApi.getMe)
            : authApi.getMe(signal))
          if (!current()) throw new CancelledError({ silent: true })
          if (!queryOwner(result)) endSession()
          return result
        } catch (error) {
          if (!current()) throw new CancelledError({ silent: true })
          if (error instanceof ApiRequestError && error.status === 401) endSession()
          throw error
        }
      },
      canRead: () => !sessionReadLimited(client),
    }
    return <SessionReadScope value={scope}>{children}</SessionReadScope>
  }
  if (limited && state === 'failed')
    return (
      <SessionWait
        response={limited.response}
        seconds={limited.seconds}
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
