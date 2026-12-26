import { useState } from 'react'

import { useTimeZone } from './index'
import { deviceZone } from './preference'

import 'client-only'

export function useInputZone(fixed = false) {
  const current = useTimeZone()
  const [locked, setLocked] = useState<{ mode: 'local' | 'utc'; zone: string }>()
  if (fixed && !locked && current.ready) setLocked({ mode: current.mode, zone: current.zone })
  const { mode, zone } = locked ?? current
  const ready = !!locked || current.ready
  const changed = mode === 'local' && current.browserZone !== zone
  function check() {
    if (!ready || changed) return false
    if (mode === 'utc' || deviceZone() === zone) return true
    current.refresh?.()
    return false
  }
  return {
    mode,
    zone,
    ready,
    changed,
    override: !!locked && mode !== current.mode,
    check,
    resetZone: () => setLocked(undefined),
    enterUtc: () => setLocked({ mode: 'utc', zone: 'UTC' }),
  }
}
