import { NextResponse } from 'next/server'
import {
  browserBootstrapResultSchema,
  DEFAULT_LOCALE,
  PRODUCT_BROWSER_BINDING_LIFETIME_MS,
  PRODUCT_BROWSER_SESSION_LIFETIME_MS,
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
import { currentFlowView } from './mfa-flow-view'
import { isProductMutationTrusted, type ProductWebContext } from './product-web-context.server'
import { withRedisRequestDeadline } from './redis-deadline'
import { sessionMetadataHeaders } from './session-metadata-headers'

import 'server-only'

/** A no-credentials round trip must finish and echo its new anchor before any password submission. */
export async function handleBrowserBootstrap(
  request: Request,
  context: ProductWebContext
): Promise<NextResponse> {
  try {
    return await withRedisRequestDeadline(request.signal, 10000, () => bootstrap(request, context))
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

async function bootstrap(request: Request, context: ProductWebContext): Promise<NextResponse> {
  if (!isProductMutationTrusted(request, context))
    throw new ContextRequestError(403, 'AUTH_ORIGIN_REJECTED')
  if (
    new URL(request.url).search ||
    !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')
  )
    throw new ContextRequestError(400, 'BAD_REQUEST')
  const input = z
    .object({
      entryId: z.string().uuid().optional(),
      passwordStart: z.literal(true).optional(),
      returnEntryId: z.string().uuid().optional(),
      entryKind: z.literal('console').optional(),
      locale: z.enum(SERVED_LOCALES).optional(),
    })
    .strict()
    .safeParse(await readContextJson(request.body, 2048))
  if (!input.success) throw new ContextRequestError(400, 'BAD_REQUEST')
  if (input.data.returnEntryId && !input.data.entryKind)
    throw new ContextRequestError(400, 'BAD_REQUEST')
  return prepareBrowserAuthAttempt(request, context, undefined, input.data)
}

/** OAuth initiation also creates only neutral state; its provider redirect must round-trip these cookies. */
export async function prepareBrowserAuthAttempt(
  request: Request,
  context: ProductWebContext,
  invitation?: InvitedBrowserAttempt,
  entry?: {
    entryId?: string
    passwordStart?: true
    oauthStart?: true
    returnEntryId?: string
    entryKind?: 'console'
    locale?: (typeof SERVED_LOCALES)[number]
  }
): Promise<NextResponse> {
  let anchor = readBrowserAnchor(request.headers, context.audience)
  const ordinaryPassword =
    context.audience === 'product' &&
    context.frontend === 'site' &&
    entry?.passwordStart === true &&
    !invitation &&
    !entry.entryKind
  const productOAuth = context.audience === 'product' && entry?.oauthStart === true
  const sessionId = readBrowserCapability(request.headers, context.cookieName)
  const pendingId = readBrowserCapability(request.headers, pendingAuthCookie(context).name)
  let restart = !anchor && !!(sessionId || pendingId)
  if (restart && !ordinaryPassword) throw changedBrowserContext()
  if (anchor) {
    const pending = await readBrowserAuthAttempt(request.headers, context, {
      allowExpired: true,
    }).catch((error: unknown) => {
      if (
        !ordinaryPassword ||
        !(error instanceof ContextRequestError) ||
        error.errorCode !== 'AUTH_CONTEXT_CHANGED'
      )
        throw error
      restart = true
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
        if (entry?.entryId && !invitation)
          return NextResponse.json({ kind: 'resume_required', flowBinding: pending.record.id })
        throw changedBrowserContext()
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
  const browserDeadline = (createdAt: string) =>
    Date.parse(createdAt) + PRODUCT_BROWSER_BINDING_LIFETIME_MS
  const sidLifetime = result.view.sidLifetimeMs ?? PRODUCT_BROWSER_SESSION_LIFETIME_MS
  if (
    (ordinaryPassword || productOAuth) &&
    result.kind === 'existing' &&
    (!result.view.createdAt ||
      browserDeadline(result.view.createdAt) < Date.now() + sidLifetime + 900000)
  ) {
    const current = sessionId ? await context.store.get(sessionId) : null
    let live = !!current
    if (current) {
      try {
        await createBrowserBindingVerifier(request.headers, context.audience)(current)
      } catch (error) {
        if (!(error instanceof ContextRequestError) || error.status !== 401) throw error
        live = false
      }
    }
    if (live && ordinaryPassword) throw changedBrowserContext()
    if (!live) {
      result = await bootstrapContext(null)
      anchor = null
      restart = ordinaryPassword
    }
  }
  if (ordinaryPassword && anchor && result.kind === 'created') {
    anchor = null
    restart = true
  }
  // An expired anchor with a visible flow/session cannot be silently replaced by a fresh context.
  if (
    anchor &&
    result.kind === 'created' &&
    (readBrowserCapability(request.headers, context.cookieName) ||
      readBrowserCapability(request.headers, pendingAuthCookie(context).name))
  )
    throw changedBrowserContext()
  const actual = result.kind === 'created' ? result.binding : anchor
  if (!actual) throw changedBrowserContext()
  let returnIdentity: { id: string; handle: string } | undefined
  let navigation: BrowserAuthAttempt['consoleEntry']
  if (entry?.entryKind === 'console') {
    const returned =
      entry.returnEntryId && !invitation
        ? await claimConsoleReturn(request, context, entry.returnEntryId, result.view)
        : undefined
    if (returned)
      returnIdentity = { id: returned.record.attemptId, handle: returned.record.pendingHandle }
    navigation = {
      locale: returned?.record.locale ?? entry.locale ?? DEFAULT_LOCALE,
      ...(returned ? { proof: returned.proof } : {}),
    }
  }
  const attempt = await createBrowserAuthAttempt(
    context,
    actual,
    result.view,
    invitation,
    returnIdentity,
    navigation,
    ordinaryPassword ? sessionId : undefined
  )
  const response = restart
    ? apiErrorResponse(request, {
        statusCode: 401,
        errorCode: 'AUTH_CONTEXT_CHANGED',
        message: 'Browser context changed; sign in again',
      })
    : NextResponse.json({ attemptId: attempt.record.id, browser: result.view })
  response.headers.set('cache-control', 'private, no-store')
  response.headers.set('referrer-policy', 'no-referrer')
  if (result.kind === 'created') {
    const cookie = browserAnchorCookie(context.audience)
    response.cookies.set(cookie.name, result.binding, {
      ...cookie.options,
      ...(context.audience === 'product' && result.view.createdAt
        ? { expires: new Date(browserDeadline(result.view.createdAt)) }
        : {}),
    })
  }
  const pending = pendingAuthCookie(context)
  response.cookies.set(pending.name, attempt.handle, pending.options)
  return response
}
