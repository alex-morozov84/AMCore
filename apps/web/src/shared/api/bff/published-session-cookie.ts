import type { NextResponse } from 'next/server'

import {
  changedBrowserContext,
  readBrowserCapability,
  unavailableBrowserContext,
} from './browser-binding.server'
import type { ProductWebContext } from './product-web-context.server'

import 'server-only'

export function publishedBrowserDeadlines(input: {
  sidExpiresAt?: string
  idleExpiresAt?: string
}) {
  const { sidExpiresAt, idleExpiresAt } = input
  const idle = Date.parse(idleExpiresAt ?? '')
  if (!sidExpiresAt || !idleExpiresAt || !(idle <= Date.parse(sidExpiresAt)))
    throw unavailableBrowserContext()
  return { sidExpiresAt, idleExpiresAt }
}

/** Repeating publication must retain the original absolute product deadline. */
export function publishedSessionCookieOptions(context: ProductWebContext, sidExpiresAt: string) {
  const expires = new Date(sidExpiresAt)
  if (!(expires.getTime() > Date.now())) throw changedBrowserContext()
  return { ...context.cookieOptions, maxAge: undefined, expires }
}

/** A confirmed, already-delivered session has no browser state to rewrite. */
export function deliverPublishedSession(
  response: NextResponse,
  source: Headers,
  context: ProductWebContext,
  sessionId: string,
  sidExpiresAt: string
) {
  if (readBrowserCapability(source, context.cookieName) === sessionId) return
  response.cookies.set(
    context.cookieName,
    sessionId,
    publishedSessionCookieOptions(context, sidExpiresAt)
  )
}
