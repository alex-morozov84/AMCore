import { NextResponse } from 'next/server'
import {
  BROWSER_BINDING_COOKIE_LIFETIME_MS,
  browserBootstrapResultSchema,
  DEFAULT_LOCALE,
  SERVED_LOCALES,
} from '@amcore/shared'
import { z } from 'zod'

import { fetchBackendResponse, getBackendBaseUrl } from '../backend-transport'
import { parseRetryAfterSeconds } from '../retry-after'

import { apiErrorResponse } from './api-error-response'
import {
  type BrowserAuthAttempt,
  createBrowserAuthAttempt,
  type InvitedBrowserAttempt,
  pendingAuthCookie,
  readBrowserAuthAttempt,
} from './browser-auth-attempt'
import {
  browserAnchorCookie,
  browserSessionIsCurrent,
  changedBrowserContext,
  createBrowserBindingVerifier,
  privateBrowserHeaders,
  readBrowserAnchor,
  readBrowserCapability,
  unavailableBrowserContext,
} from './browser-binding.server'
import { claimConsoleReturn } from './console-return-claim'
import { readContextJson } from './context-body-budget'
import { ContextRequestError } from './context-errors'
import { contextSessionBinding } from './context-session'
import { currentFlowView } from './mfa-flow-view'
import { isProductMutationTrusted, type ProductWebContext } from './product-web-context.server'
import { withRedisRequestDeadline } from './redis-deadline'
import { retirePendingSignIn } from './retire-pending-sign-in'
import { sessionMetadataHeaders } from './session-metadata-headers'
import { getPublicSignupPolicy } from './signup-policy'

import 'server-only'

/** A no-credentials round trip must finish and echo its new anchor before any password submission. */
export async function handleBrowserBootstrap(
  request: Request,
  context: ProductWebContext,
  routeIntent?: 'invitation'
): Promise<NextResponse> {
  try {
    return await withRedisRequestDeadline(request.signal, 10000, () =>
      bootstrap(request, context, routeIntent)
    )
  } catch (error) {
    if (!(error instanceof ContextRequestError) || error.errorCode !== 'AUTH_CONTEXT_CHANGED')
      throw error
    // This response may arrive after another login. Never delete its cookies.
    const response = apiErrorResponse(request, {
      statusCode: 401,
      errorCode: 'AUTH_CONTEXT_CHANGED',
      message: 'Browser context changed; sign in again',
    })
    return response
  }
}

async function bootstrap(
  request: Request,
  context: ProductWebContext,
  routeIntent?: 'invitation'
): Promise<NextResponse> {
  if (!isProductMutationTrusted(request, context))
    throw new ContextRequestError(403, 'AUTH_ORIGIN_REJECTED')
  if (
    new URL(request.url).search ||
    !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')
  )
    throw new ContextRequestError(400, 'BAD_REQUEST')
  const input = z
    .object({
      intent: z.enum(['sign-in', 'register', 'recover', 'passive']).default('passive'),
      returnEntryId: z.string().uuid().optional(),
      entryKind: z.literal('console').optional(),
      locale: z.enum(SERVED_LOCALES).optional(),
    })
    .strict()
    .safeParse(await readContextJson(request.body, 2048))
  if (!input.success) throw new ContextRequestError(400, 'BAD_REQUEST')
  if (input.data.returnEntryId && !input.data.entryKind)
    throw new ContextRequestError(400, 'BAD_REQUEST')
  return prepareBrowserAuthAttempt(request, context, {
    ...input.data,
    intent: routeIntent ?? input.data.intent,
  })
}

/** OAuth initiation also creates only neutral state; its provider redirect must round-trip these cookies. */
export async function prepareBrowserAuthAttempt(
  request: Request,
  context: ProductWebContext,
  entry: {
    intent: 'sign-in' | 'register' | 'recover' | 'invitation' | 'passive'
    invitation?: InvitedBrowserAttempt
    returnEntryId?: string
    entryKind?: 'console'
    locale?: (typeof SERVED_LOCALES)[number]
  }
): Promise<NextResponse> {
  const { intent, invitation } = entry
  if (intent === 'register') {
    if (context.audience !== 'product' || context.frontend !== 'site') throw changedBrowserContext()
    const signup = await getPublicSignupPolicy()
    if (signup === null) throw unavailableBrowserContext()
    if (!signup) throw new ContextRequestError(403, 'PUBLIC_SIGNUP_DISABLED')
  }
  const anchor = readBrowserAnchor(request.headers, context.audience)
  const canRestart = intent !== 'passive'
  const registration = intent === 'register'
  const sessionId = readBrowserCapability(request.headers, context.cookieName)
  const pendingId = readBrowserCapability(request.headers, pendingAuthCookie(context).name)
  if (!anchor && (sessionId || pendingId) && !canRestart) throw changedBrowserContext()
  if (anchor && sessionId) {
    const current = await context.store.get(sessionId)
    if (current) {
      const live = await browserSessionIsCurrent(
        current,
        createBrowserBindingVerifier(request.headers, context.audience)
      )
      if (live) {
        if (intent === 'invitation') throw changedBrowserContext()
        return NextResponse.json(
          { kind: 'session_active', contextSession: contextSessionBinding(sessionId, current) },
          { headers: { 'cache-control': 'private, no-store' } }
        )
      }
    }
  }
  if (anchor) {
    const pending = await readBrowserAuthAttempt(request.headers, context, {
      allowExpired: true,
    }).catch((error: unknown) => {
      if (
        !canRestart ||
        !(error instanceof ContextRequestError) ||
        error.errorCode !== 'AUTH_CONTEXT_CHANGED'
      )
        throw error
      return null
    })
    if (
      pending &&
      !pending.record.cancelled &&
      'flow' in pending.record &&
      !['published', 'cleanup_needed'].includes(pending.record.state) &&
      !['completed', 'cancelled', 'restart_required', 'expired'].includes(pending.record.flow.state)
    ) {
      let live = true
      try {
        const status = await currentFlowView(request, context, pending.record)
        live =
          status.kind !== 'flow' ||
          !['completed', 'cancelled', 'restart_required', 'expired'].includes(status.state)
      } catch (error) {
        // Only an authoritative refusal makes this exact old continuation inert.
        if (!(error instanceof ContextRequestError) || error.errorCode !== 'AUTH_CONTEXT_CHANGED')
          throw error
        live = false
      }
      if (live) {
        if (
          registration &&
          request.method === 'POST' &&
          pending.record.intent === 'sign-in' &&
          pending.record.standaloneSignIn
        ) {
          await retirePendingSignIn(request, context, pending.record, true)
        } else if (canRestart && intent !== 'invitation')
          return NextResponse.json({ kind: 'resume_required', flowBinding: pending.record.id })
        else throw changedBrowserContext()
      }
    }
  }
  async function bootstrapContext(binding: string | null) {
    const upstream = await fetchBackendResponse(
      `${getBackendBaseUrl()}/api/v1/auth/browser-publications/bootstrap`,
      request.headers,
      {
        method: 'POST',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
        headers: {
          ...context.apiHeaders,
          ...sessionMetadataHeaders(request.headers),
          ...privateBrowserHeaders(context.audience),
          'content-type': 'application/json',
        },
        body: JSON.stringify(binding ? { binding } : {}),
      }
    )
    if (upstream.status === 429)
      throw new ContextRequestError(
        429,
        'RATE_LIMIT_EXCEEDED',
        parseRetryAfterSeconds(upstream.headers)
      )
    if (!upstream.ok) throw unavailableBrowserContext()
    const parsed = browserBootstrapResultSchema.safeParse(
      await readContextJson(upstream.body, 2048)
    )
    if (!parsed.success) throw unavailableBrowserContext()
    return parsed.data
  }
  let result = await bootstrapContext(anchor)
  if (result.kind === 'existing' && canRestart && result.view.state === 'published') {
    // The old context can still own a family even when this browser lost its SID.
    // Start independently instead of retiring that family's authority.
    result = await bootstrapContext(null)
  }
  if (anchor && result.kind === 'created' && !canRestart) throw changedBrowserContext()
  const actual = result.kind === 'created' ? result.binding : anchor
  if (!actual) throw changedBrowserContext()
  let returnIdentity: { id: string; handle: string } | undefined
  let navigation: BrowserAuthAttempt['consoleEntry']
  if (entry?.entryKind === 'console') {
    const returned =
      entry.returnEntryId &&
      !invitation &&
      result.kind === 'existing' &&
      result.view.state === 'logged_out'
        ? await claimConsoleReturn(request, context, entry.returnEntryId, result.view).catch(
            (error: unknown) => {
              if (
                !(error instanceof ContextRequestError) ||
                error.errorCode !== 'AUTH_CONTEXT_CHANGED'
              )
                throw error
              return undefined
            }
          )
        : undefined
    if (returned)
      returnIdentity = { id: returned.record.attemptId, handle: returned.record.pendingHandle }
    navigation = {
      locale: returned?.record.locale ?? entry.locale ?? DEFAULT_LOCALE,
      ...(returned ? { proof: returned.proof } : {}),
    }
  }
  let attempt = await createBrowserAuthAttempt(
    context,
    actual,
    result.view,
    invitation,
    returnIdentity,
    navigation,
    canRestart ? sessionId : undefined,
    intent
  )
  if (returnIdentity && navigation && attempt.record.state !== 'ready') {
    // A consumed claim cannot authorize another credential submission or carry its target.
    attempt = await createBrowserAuthAttempt(
      context,
      actual,
      result.view,
      undefined,
      undefined,
      { locale: navigation.locale },
      sessionId,
      'sign-in'
    )
  }
  const response = NextResponse.json({ attemptId: attempt.record.id, browser: result.view })
  response.headers.set('cache-control', 'private, no-store')
  response.headers.set('referrer-policy', 'no-referrer')
  // The browser does not tell us when an older binding cookie will actually expire.
  // Align it at the neutral round trip, never in the response that also carries a SID.
  if (result.kind === 'created' || result.view.state !== 'published') {
    const cookie = browserAnchorCookie(context.audience)
    response.cookies.set(cookie.name, actual, {
      ...cookie.options,
      maxAge: BROWSER_BINDING_COOKIE_LIFETIME_MS / 1000,
    })
  }
  const pending = pendingAuthCookie(context)
  response.cookies.set(pending.name, attempt.handle, pending.options)
  return response
}
