'use client'

import * as React from 'react'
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

// Changing Context before a streamed Suspense boundary hydrates can replace its server markup.
function timeSource(value: TimePreference) {
  const listeners = new Set<() => void>()
  return {
    read: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    publish(next: TimePreference) {
      value = next
      listeners.forEach((notify) => notify())
    },
  }
}
const empty: TimePreference = {}
const Context = React.createContext(timeSource(empty))
type Props = React.PropsWithChildren<{ value?: TimePreference }>

export function ConsoleTimeZoneProvider({ children, value = empty }: Props) {
  const [source] = React.useState(() => timeSource(value))
  React.useLayoutEffect(() => source.publish(value), [source, value])
  return <Context.Provider value={source}>{children}</Context.Provider>
}

export function useTimeZone() {
  const { subscribe, read } = React.useContext(Context)
  const snapshot = React.useSyncExternalStore(subscribe, read, () => undefined)
  const hydrated = snapshot !== undefined
  const pref = snapshot ?? empty
  const ready = hydrated && !!pref.mode && (pref.mode === 'utc' || !!pref.browserZone)
  const mode = ready ? pref.mode! : 'utc'
  return { ...pref, ready, hydrated, mode, zone: mode === 'local' ? pref.browserZone! : 'UTC' }
}
export const useConsoleTimeZone = useTimeZone
