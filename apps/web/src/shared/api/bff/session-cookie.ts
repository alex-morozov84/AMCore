import { VAULT_TTL_SECONDS } from './vault-constants'

import 'server-only'

/** The product SID selects the vault entry. The separate browser binding is also required. */
export const SESSION_COOKIE_NAME = 'amcore_session'

export interface SessionCookieOptions {
  httpOnly: true
  secure: boolean
  sameSite: 'lax' | 'strict'
  path: string
  maxAge: number
}

/** Base options only. Publication replaces maxAge with the API's absolute SID expiry. */
export function sessionCookieOptions(
  audience: 'product' | 'staff' = 'product'
): SessionCookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: audience === 'product' ? 'lax' : 'strict',
    path: '/',
    maxAge: VAULT_TTL_SECONDS,
  }
}
