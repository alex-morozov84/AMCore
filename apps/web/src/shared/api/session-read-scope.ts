'use client'

import { createContext } from 'react'

/** Only shells that provide recovery suppress the Query's automatic refetches. */
export const SessionReadScope = createContext<(() => void) | null>(null)
