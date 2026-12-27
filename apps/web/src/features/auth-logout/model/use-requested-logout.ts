import { useLayoutEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { captureQuerySession } from '@/shared/api/query-session'

import { captureLogoutSession } from './logout-session'

import 'client-only'

export type RequestLogout = (
  proceed: () => void | Promise<void>,
  expected: string,
  current: () => boolean
) => void | Promise<void>

/** A product dialog can outlive the click, the page, or the signed-in user. */
export function useRequestedLogout(request?: RequestLogout) {
  const client = useQueryClient()
  const pending = useRef<symbol | undefined>(undefined)
  const starting = useRef<symbol | undefined>(undefined)
  const enabled = !!request
  useLayoutEffect(() => {
    if (!enabled) return
    const cancel = () => {
      pending.current = undefined
      starting.current = undefined
    }
    window.addEventListener('pagehide', cancel)
    return () => {
      cancel()
      window.removeEventListener('pagehide', cancel)
    }
  }, [enabled])

  if (!request) return undefined
  return async (
    proceed: Parameters<RequestLogout>[0],
    expected: string,
    eligible?: () => boolean
  ) => {
    if (starting.current) return
    if (!expected || captureQuerySession(client).owner?.contextSession !== expected) return
    const sameSession = captureLogoutSession(client, expected)
    const attempt = Symbol()
    pending.current = attempt
    const current = () => pending.current === attempt && sameSession() && (!eligible || eligible())
    const proceedOnce = () => {
      if (!current()) return
      pending.current = undefined
      return proceed()
    }
    starting.current = attempt
    try {
      await request(proceedOnce, expected, current)
    } finally {
      if (starting.current === attempt) starting.current = undefined
    }
  }
}
