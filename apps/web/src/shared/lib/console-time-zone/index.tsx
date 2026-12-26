'use client'

import { createContext, type ReactNode, useContext, useSyncExternalStore } from 'react'
import type { TimeMode } from '@amcore/shared'

export interface TimePreference {
  mode?: TimeMode
  browserZone?: string
  retryAt?: number
  status?: 'saving' | 'failed' | 'unknown' | 'unavailable' | 'changed'
  setMode?: (mode: TimeMode, onSaved: () => void) => void
  syncZone?: () => void
  refresh?: () => void
}
const Context = createContext<TimePreference>({})
const none = () => () => {}
const client = () => true
const server = () => false

export function ConsoleTimeZoneProvider({
  children,
  value,
}: {
  children: ReactNode
  value?: TimePreference
}) {
  return <Context.Provider value={value ?? {}}>{children}</Context.Provider>
}

/** Late streamed consumers must start with the same UTC markup as the server. */
export function useTimeZone() {
  const pref = useContext(Context)
  const hydrated = useSyncExternalStore(none, client, server)
  const ready = hydrated && !!pref.mode && (pref.mode === 'utc' || !!pref.browserZone)
  const mode = ready ? pref.mode! : 'utc'
  return { ...pref, ready, hydrated, mode, zone: mode === 'local' ? pref.browserZone! : 'UTC' }
}
export const useConsoleTimeZone = useTimeZone
