import { BROWSER_AUTH_HEADERS, frontendAuthPath, localizedFrontendUrl } from '@amcore/shared'

import { fetchBackendResponse, getBackendBaseUrl } from '../backend-transport'

import {
  browserAnchorCookie,
  browserSessionHeaders,
  privateBrowserHeaders,
  readBrowserAnchor,
} from './browser-binding.server'
import { prepareBrowserAuthAttempt } from './browser-bootstrap-handler'
import { ContextRequestError } from './context-errors'
import { getOptionalSessionEntry } from './dal'
import { cancelInvitedOAuthForOrdinaryStart } from './invitation-auth-lifecycle'
import { startInvitedOAuth } from './invitation-oauth-start'
import { invitationPagePath } from './invitation-surface'
import { isFormPostProvider, relayOAuthCookies } from './oauth-cookie-relay'
import { oauthEntryLocale, oauthLoginFailure } from './oauth-login-failure'
import type { ProductWebContext } from './product-web-context.server'
import { isProductMutationTrusted } from './product-web-context.server'
import { sessionMetadataHeaders } from './session-metadata-headers'

import 'server-only'

const API_URL = getBackendBaseUrl()

/**
 * OAuth init/callback proxy (ADR-068). Unlike `authenticated-proxy.ts`, this is
 * deliberately unauthenticated and forwards the browser's own cookies
 * upstream rather than stripping them: the backend's callback handler reads
 * its `oauth_state`/`oauth_state_apple` binding-nonce cookie
 * (`readOAuthBindingNonce`) directly off this request. The point of routing
 * these two legs through the frontend's own origin at all is so the
 * backend's `Set-Cookie` responses (the binding nonce on init, the
 * `refresh_token` it mints on a successful login callback) land scoped to
 * the frontend's host instead of `apps/api`'s — see the module doc on
 * `oauth-cookie-relay.ts` for why that's required for Apple, and
 * `oauth-exchange-handler.ts` for why the frontend needs that
 * `refresh_token` cookie at all.
 *
 * `redirect: 'manual'` is required: the default `follow` would swallow the
 * intermediate 302's `Location` and `Set-Cookie` before this code ever saw
 * them.
 */
async function fetchUpstream(
  request: Request,
  upstreamPath: string,
  proof?: Headers,
  signal?: AbortSignal,
  context?: ProductWebContext
): Promise<Response> {
  const upstream = new URL(`${API_URL}/api/v1${upstreamPath}`)
  upstream.search = new URL(request.url).search
  upstream.searchParams.delete('invitationAttempt')
  upstream.searchParams.delete('intent')

  const hasBody = request.method === 'POST' && request.body !== null
  const headers = new Headers({
    ...sessionMetadataHeaders(request.headers),
    ...context?.apiHeaders,
  })
  const nonceName = upstreamPath.endsWith('/callback')
    ? upstreamPath.includes('/apple/')
      ? context?.frontend === 'admin'
        ? 'amcore_admin_oauth_state_apple'
        : 'oauth_state_apple'
      : context?.frontend === 'admin'
        ? 'amcore_admin_oauth_state'
        : 'oauth_state'
    : null
  const cookies = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((value) => value.trim())
    .filter((value) => nonceName && value.startsWith(`${nonceName}=`))
  if (cookies.length === 1) headers.set('cookie', cookies[0]!)
  proof?.forEach((value, name) => headers.set(name, value))
  const acceptLanguage = request.headers.get('accept-language')
  if (acceptLanguage) headers.set('accept-language', acceptLanguage)
  const contentType = request.headers.get('content-type')
  if (hasBody && contentType) headers.set('content-type', contentType)

  return fetchBackendResponse(upstream, request.headers, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
    cache: 'no-store',
    signal: signal ?? AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
    ...(hasBody ? { duplex: 'half' } : {}),
  })
}

function relayResponse(
  upstream: Response,
  provider: string,
  context?: ProductWebContext
): Response {
  const headers = new Headers()
  headers.set('cache-control', 'private, no-store')
  headers.set('referrer-policy', 'no-referrer')
  headers.set('x-robots-tag', 'noindex, nofollow')
  const location = upstream.headers.get('location')
  if (location) headers.set('location', location)
  const retryAfter = upstream.headers.get('retry-after')
  if (retryAfter) headers.set('retry-after', retryAfter)
  const contentType = upstream.headers.get('content-type')
  if (contentType) headers.set('content-type', contentType)
  relayOAuthCookies(upstream, provider, headers, context)

  return new Response(upstream.body, { status: upstream.status, headers })
}

/** `GET /api/auth/oauth/:provider` -> backend `GET /auth/oauth/:provider`. */
async function authorize(
  request: Request,
  provider: string,
  context?: ProductWebContext
): Promise<Response> {
  const query = new URL(request.url).searchParams
  if (query.has('invitationAttempt')) {
    if (query.size !== 1) return new Response(null, { status: 400 })
    try {
      const upstream = await startInvitedOAuth(
        request,
        provider,
        query.get('invitationAttempt')!,
        (proof, signal) =>
          fetchUpstream(
            request,
            `/auth/oauth/${encodeURIComponent(provider)}`,
            proof,
            signal,
            context
          ).then((response) => relayResponse(response, provider, context)),
        context
      )
      return upstream
    } catch (error) {
      if (!context) throw error
      const temporary = !(error instanceof ContextRequestError) || [429, 503].includes(error.status)
      const location = new URL(
        localizedFrontendUrl(
          context.origin,
          oauthEntryLocale(request),
          invitationPagePath('invite/unusable', context)
        )
      )
      if (temporary) location.searchParams.set('reason', 'unavailable')
      return new Response(null, {
        status: 303,
        headers: {
          location: location.toString(),
          'cache-control': 'private, no-store',
          'referrer-policy': 'no-referrer',
          'x-robots-tag': 'noindex, nofollow',
        },
      })
    }
  }
  await cancelInvitedOAuthForOrdinaryStart(request, context)
  if (!context) throw new ContextRequestError(503, 'SERVICE_UNAVAILABLE')
  const intent = query.get('intent') === 'register' ? 'register' : 'sign-in'
  const bootstrap = await prepareBrowserAuthAttempt(request, context, { intent })
  const prepared = (await bootstrap.json()) as
    | { attemptId: string; browser: { contextId: string; generation: number } }
    | { kind: 'session_active' }
    | { kind: 'resume_required'; flowBinding: string }
  if ('kind' in prepared) {
    const resume = prepared.kind === 'resume_required'
    const destination = resume ? frontendAuthPath(context.frontend, '/mfa') : context.entryPath
    const location = new URL(
      localizedFrontendUrl(context.origin, oauthEntryLocale(request), destination)
    )
    if (resume) location.searchParams.set('flow', prepared.flowBinding)
    return new Response(null, {
      status: 303,
      headers: {
        location: location.toString(),
        'cache-control': 'private, no-store',
        'referrer-policy': 'no-referrer',
        'x-robots-tag': 'noindex, nofollow',
      },
    })
  }
  const anchor =
    bootstrap.cookies.get(browserAnchorCookie(context.audience).name)?.value ??
    readBrowserAnchor(request.headers, context.audience)
  if (!anchor) throw new ContextRequestError(401, 'AUTH_CONTEXT_CHANGED')
  const proof = new Headers({
    ...privateBrowserHeaders(context.audience),
    [BROWSER_AUTH_HEADERS.binding]: anchor,
    [BROWSER_AUTH_HEADERS.contextId]: prepared.browser.contextId,
    [BROWSER_AUTH_HEADERS.generation]: String(prepared.browser.generation),
    'x-amcore-oauth-attempt': prepared.attemptId,
  })
  const upstream = await fetchUpstream(
    request,
    `/auth/oauth/${encodeURIComponent(provider)}`,
    proof,
    undefined,
    context
  )
  const response = relayResponse(upstream, provider, context)
  for (const cookie of bootstrap.headers.getSetCookie())
    response.headers.append('set-cookie', cookie)
  return response
}

/** Document navigation failures return to the human-facing login form. */
export async function proxyOAuthAuthorize(
  request: Request,
  provider: string,
  context?: ProductWebContext
): Promise<Response> {
  const destination = request.headers.get('sec-fetch-dest')
  const prefetch = ['purpose', 'sec-purpose'].some((name) =>
    /prefetch/i.test(request.headers.get(name) ?? '')
  )
  const isDocumentRequest = (destination === null || destination === 'document') && !prefetch
  if (context?.frontend === 'admin' && !isDocumentRequest)
    return new Response(null, { status: 400 })
  if (context?.audience === 'product') {
    const site = request.headers.get('sec-fetch-site')
    const trusted =
      site === null ? isProductMutationTrusted(request, context) : site === 'same-origin'
    if (!trusted || !isDocumentRequest)
      return new Response(null, { status: 403, headers: { 'cache-control': 'private, no-store' } })
  }
  try {
    const response = await authorize(request, provider, context)
    if (context && ![302, 303].includes(response.status))
      return oauthLoginFailure(request, provider, context, response)
    return response
  } catch (error) {
    if (context)
      return oauthLoginFailure(
        request,
        provider,
        context,
        error instanceof ContextRequestError ? error : undefined
      )
    throw error
  }
}

/**
 * `GET|POST /api/auth/oauth/:provider/callback` -> backend
 * `GET|POST /auth/oauth/:provider/callback`. POST only applies to Apple's
 * `response_mode=form_post`; the raw `application/x-www-form-urlencoded`
 * body is forwarded unparsed.
 */
export async function proxyOAuthCallback(
  request: Request,
  provider: string,
  context?: ProductWebContext
): Promise<Response> {
  if (isFormPostProvider(provider) ? request.method !== 'POST' : request.method !== 'GET') {
    return new Response(null, { status: 405 })
  }
  try {
    const upstream = await fetchUpstream(
      request,
      `/auth/oauth/${encodeURIComponent(provider)}/callback`,
      undefined,
      undefined,
      context
    )
    if (context && ![302, 303].includes(upstream.status))
      return oauthLoginFailure(request, provider, context, upstream)
    return relayResponse(upstream, provider, context)
  } catch (error) {
    if (context)
      return oauthLoginFailure(
        request,
        provider,
        context,
        error instanceof ContextRequestError ? error : undefined
      )
    throw error
  }
}

/** Link is an authenticated mutation despite the provider's GET redirect protocol. */
export async function proxyOAuthLink(
  request: Request,
  provider: string,
  context: ProductWebContext
): Promise<Response> {
  if (!isProductMutationTrusted(request, context))
    throw new ContextRequestError(403, 'AUTH_ORIGIN_REJECTED')
  if (!['google', 'github', 'apple', 'telegram'].includes(provider))
    throw new ContextRequestError(404, 'NOT_FOUND')
  const entry = await getOptionalSessionEntry(
    context.frontend === 'admin' ? 'admin-auth' : 'site-auth'
  )
  if (!entry) throw new ContextRequestError(401, 'UNAUTHORIZED')
  const upstream = await fetchUpstream(
    request,
    `/auth/oauth/${provider}/link`,
    new Headers({
      authorization: `Bearer ${entry.accessToken}`,
      ...browserSessionHeaders(request.headers, context.audience, entry),
    }),
    undefined,
    context
  )
  if (![302, 303].includes(upstream.status))
    return oauthLoginFailure(request, provider, context, upstream)
  return relayResponse(upstream, provider, context)
}
