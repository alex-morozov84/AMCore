import { VAULT_TTL_SECONDS } from './vault-constants'

import 'server-only'

/**
 * The only cookie the browser ever holds for the web app's authenticated
 * state (ADR-068) — an opaque, Next-issued session id. Never the backend's
 * own `refresh_token` or an access token in any form.
 */
export const SESSION_COOKIE_NAME = 'amcore_session'

export interface SessionCookieOptions {
  httpOnly: true
  secure: boolean
  sameSite: 'lax' | 'strict'
  path: string
  maxAge: number
}

/** Cookie policy for the selected web audience. Direct API cookies have their own policy. */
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
