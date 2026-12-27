import type { ReactNode } from 'react'

import type { RequestLogout } from '@/features/auth-logout'

export function usePersonalLogout(): {
  request?: RequestLogout
  blocked?: boolean
  feedback: ReactNode
} {
  return { feedback: null }
}
