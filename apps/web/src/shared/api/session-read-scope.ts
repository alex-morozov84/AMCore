'use client'

import { createContext } from 'react'

import type { UserEnvelope } from './query-session'

/** Only shells that provide recovery suppress the Query's automatic refetches. */
export const SessionReadScope = createContext<{
  endSession(): void
  read(signal: AbortSignal): Promise<UserEnvelope>
  canRead(): boolean
} | null>(null)
