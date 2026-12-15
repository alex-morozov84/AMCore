'use client'

import { createContext, type ReactNode, useContext } from 'react'

const Passkeys = createContext(false)

export function PasskeyFeature({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return <Passkeys.Provider value={enabled}>{children}</Passkeys.Provider>
}

export function usePasskeyFeature() {
  return useContext(Passkeys)
}
