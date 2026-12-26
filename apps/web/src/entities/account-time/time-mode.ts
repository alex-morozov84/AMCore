import { useEffect, useMemo, useRef, useState } from 'react'
import { type TimeMode, timeModeSchema } from '@amcore/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { parseContextResponse } from '@/shared/api/context-response'
import { apiClient, ApiRequestError } from '@/shared/api/http-client'
import { markSessionChanged } from '@/shared/api/portal-session-marker'
import {
  captureQuerySession,
  isCurrentQuerySession,
  personalKey,
  type QueryOwner,
  sameQueryOwner,
} from '@/shared/api/query-session'
import { getConsolePublicApiPath } from '@/shared/lib/console-public-api-path'
import type { TimePreference } from '@/shared/lib/console-time-zone'
import { deviceZone } from '@/shared/lib/console-time-zone/preference'

import 'client-only'

const marker = 'amcore-time-mode-changed'
export type Source = 'product' | 'console' | 'invite'
function lost(error: unknown) {
  return error instanceof ApiRequestError && [401, 403, 409].includes(error.status)
}
function uncertain(error: unknown) {
  return !(error instanceof ApiRequestError) || error.status >= 500
}
export function useTimePreference(owner: QueryOwner | null, source: Source): TimePreference {
  const client = useQueryClient()
  const path = source === 'console' ? getConsolePublicApiPath('/time-mode') : '/time-mode'
  const userId = owner?.userId
  const binding = owner?.contextSession ?? ''
  const headers = { 'x-amcore-context-session': binding }
  const parse = (result: unknown) => parseContextResponse(binding, timeModeSchema, result).mode
  const [browserZone, setZone] = useState<string>()
  const [, setOffset] = useState<number>()
  const syncZone = () => {
    setZone(deviceZone())
    setOffset(new Date().getTimezoneOffset())
  }
  // Overlapping requests share the latest deadline only within this query identity.
  const { queryKey, deadline } = useMemo(() => {
    const key = personalKey(userId ? { userId, contextSession: binding } : null)
    let until = 0
    function deadline(error?: unknown) {
      if (error instanceof ApiRequestError && error.retryAfterSeconds)
        until = Math.max(until, Date.now() + error.retryAfterSeconds * 1000)
      return until
    }
    return { queryKey: [...key, 'time-mode', source], deadline }
  }, [binding, source, userId])
  const query = useQuery({
    queryKey,
    enabled: !!owner,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      try {
        return parse(await apiClient.get(path, { signal, headers }))
      } catch (error) {
        if (!signal.aborted) deadline(error)
        throw error
      }
    },
  })
  const { refetch } = query
  useEffect(() => {
    const refresh = (event: Event) => {
      if (document.hidden || ('persisted' in event && !event.persisted)) return
      if ('key' in event && event.key !== marker) return
      syncZone()
      if (!binding || Date.now() < deadline()) return
      // A hidden tab may miss a change. Even the initial GET can predate the new choice.
      if (event.type === 'storage' || event.type === 'visibilitychange')
        void client.cancelQueries({ queryKey, exact: true })
      void refetch({ cancelRefetch: false })
    }
    syncZone()
    const listeners = new AbortController()
    for (const type of ['storage', 'pageshow', 'online', 'focus'])
      window.addEventListener(type, refresh, { signal: listeners.signal })
    document.addEventListener('visibilitychange', refresh, { signal: listeners.signal })
    return () => listeners.abort()
  }, [binding, client, deadline, queryKey, refetch])
  const mutation = useMutation({
    mutationKey: queryKey,
    networkMode: 'always',
    retry: false,
    mutationFn: async (mode: TimeMode) => {
      const captured = captureQuerySession(client)
      const current = () =>
        source !== 'product' ||
        (sameQueryOwner(owner, captured.owner) && isCurrentQuerySession(client, captured))
      const entry = client.getQueryCache().find({ queryKey, exact: true })
      const valid = () =>
        entry &&
        entry === client.getQueryCache().find({ queryKey, exact: true }) &&
        entry.getObserversCount() > 0 &&
        current()
      await client.cancelQueries({ queryKey })
      if (!valid() || source === 'invite') throw new Error('CONTEXT_SESSION_CHANGED')
      const saved = parse(await apiClient.patch(path, { mode }, { headers }))
      markSessionChanged(marker)
      await client.cancelQueries({ queryKey })
      if (valid()) {
        client.setQueryData(queryKey, saved)
        return saved
      }
    },
    onSettled: (saved, error) => {
      const retryAt = deadline(error)
      if (Date.now() >= retryAt && (saved || (error && uncertain(error))))
        void client.invalidateQueries({ queryKey, exact: true })
    },
  })
  const writeVersion = useRef(0)
  const refresh = () => {
    const version = writeVersion.current
    syncZone()
    if (owner && Date.now() >= deadline()) {
      void refetch({ cancelRefetch: false }).then((result) => {
        if (result.isSuccess && version === writeVersion.current && !mutation.isPending)
          mutation.reset()
      })
    }
  }
  const changed =
    lost(query.error) ||
    lost(mutation.error) ||
    (mutation.error instanceof Error && mutation.error.message === 'CONTEXT_SESSION_CHANGED')
  const unknown = mutation.isError && uncertain(mutation.error)
  const status = changed
    ? 'changed'
    : mutation.isPending
      ? 'saving'
      : unknown
        ? 'unknown'
        : mutation.isError
          ? 'failed'
          : query.isError || (!browserZone && query.data === 'local')
            ? 'unavailable'
            : undefined
  return {
    syncZone,
    retryAt: deadline(),
    browserZone,
    mode: changed ? undefined : query.data,
    status,
    refresh,
    setMode:
      !owner || source === 'invite' || changed || unknown || mutation.isPending || !query.data
        ? undefined
        : (mode, onSaved) => {
            if (Date.now() < deadline() || mode === query.data) return
            writeVersion.current++
            mutation.mutate(mode, {
              onSuccess(saved) {
                if (saved === mode) onSaved()
              },
            })
          },
  }
}
