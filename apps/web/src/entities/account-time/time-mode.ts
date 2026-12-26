import { useEffect, useRef, useState } from 'react'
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
export function useTimePreference(owner: QueryOwner | null, source: Source): TimePreference {
  const client = useQueryClient()
  const path = source === 'console' ? getConsolePublicApiPath('/time-mode') : '/time-mode'
  const queryKey = [...personalKey(owner), 'time-mode', source]
  const binding = owner?.contextSession ?? ''
  const headers = { 'x-amcore-context-session': binding }
  const parse = (result: unknown) => parseContextResponse(binding, timeModeSchema, result).mode
  const [browserZone, setZone] = useState<string>()
  const [, setOffset] = useState<number>()
  const syncZone = () => {
    setZone(deviceZone())
    setOffset(new Date().getTimezoneOffset())
  }
  const [until, setUntil] = useState(0)
  const pause = (error: unknown) => {
    if (error instanceof ApiRequestError && error.retryAfterSeconds)
      setUntil(Date.now() + error.retryAfterSeconds * 1000)
  }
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
        pause(error)
        throw error
      }
    },
  })
  const { refetch } = query
  useEffect(() => {
    const refresh = () => {
      if (document.hidden) return
      syncZone()
      if (binding && Date.now() >= until) void refetch({ cancelRefetch: false })
    }
    syncZone()
    const storage = (event: StorageEvent) => {
      if (event.key === marker) refresh()
    }
    const show = (event: PageTransitionEvent) => {
      if (event.persisted) refresh()
    }
    const listeners = new AbortController()
    const { signal } = listeners
    window.addEventListener('storage', storage, { signal })
    window.addEventListener('pageshow', show, { signal })
    document.addEventListener('visibilitychange', refresh, { signal })
    window.addEventListener('online', refresh, { signal })
    window.addEventListener('focus', refresh, { signal })
    return () => listeners.abort()
  }, [binding, refetch, until])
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
        if (Date.now() >= until) void client.invalidateQueries({ queryKey, exact: true })
        return saved
      }
    },
    onError: (error) => {
      pause(error)
      if (!(error instanceof ApiRequestError) || (error.status >= 500 && !error.retryAfterSeconds))
        void client.invalidateQueries({ queryKey, exact: true })
    },
  })
  const writeVersion = useRef(0)
  const refresh = () => {
    const version = writeVersion.current
    syncZone()
    if (owner && Date.now() >= until) {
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
  const unknown =
    mutation.isError &&
    (!(mutation.error instanceof ApiRequestError) || mutation.error.status >= 500)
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
    retryAt: until,
    browserZone,
    mode: changed ? undefined : query.data,
    status,
    refresh,
    setMode:
      !owner || source === 'invite' || changed || unknown || mutation.isPending || !query.data
        ? undefined
        : (mode, onSaved) => {
            if (Date.now() < until || mode === query.data) return
            writeVersion.current++
            mutation.mutate(mode, {
              onSuccess(saved) {
                if (saved === mode) onSaved()
              },
            })
          },
  }
}
