'use client'

import { useState } from 'react'

import { useInputZone } from '@/shared/lib/console-time-zone/use-input-zone'

import { editAuditEndpoint, knownAuditEndpoint, projectAuditEndpoint } from './audit-endpoint-state'

export function useAuditRangeDraft(start: string, end: string) {
  const input = useInputZone()
  const { mode, zone } = input
  const [from, setFrom] = useState(() => knownAuditEndpoint(start, mode))
  const [to, setTo] = useState(() => knownAuditEndpoint(end, mode))
  return {
    input,
    from: projectAuditEndpoint(from, mode),
    to: projectAuditEndpoint(to, mode),
    setFrom: (text: string) => input.check() && setFrom(editAuditEndpoint(text, mode, zone)),
    setTo: (text: string) => input.check() && setTo(editAuditEndpoint(text, mode, zone)),
    setInstants: (start: string, end: string) => {
      setFrom(knownAuditEndpoint(start, mode))
      setTo(knownAuditEndpoint(end, mode))
    },
  }
}
