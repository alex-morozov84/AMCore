import { changedBrowserContext } from './browser-binding.server'
import type { ProductWebContext } from './product-web-context.server'

import 'server-only'

/** Repeating publication must retain the original absolute product deadline. */
export function publishedSessionCookieOptions(
  context: ProductWebContext,
  sidExpiresAt: string | undefined
) {
  if (context.audience !== 'product') return context.cookieOptions
  const expires = new Date(sidExpiresAt ?? '')
  if (!(expires.getTime() > Date.now())) throw changedBrowserContext()
  return { ...context.cookieOptions, maxAge: undefined, expires }
}
