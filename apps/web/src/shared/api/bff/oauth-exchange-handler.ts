import { createHash } from 'node:crypto'

import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { productAdminReturnPath } from '@amcore/shared'
import { AuthErrorCode, coerceSupportedLocale, localizedFrontendUrl } from '@amcore/shared'
import { frontendAuthPath, parseProductAdminReturn } from '@amcore/shared'

import { readBrowserAuthAttempt } from './browser-auth-attempt'
import { handleBrowserOAuth } from './browser-login-handler'
import { ContextRequestError } from './context-errors'
import { recoverPublishedInvitedOAuth } from './invitation-oauth-recovery'
import { invitationCanonicalOrigin } from './invitation-render-request'
import { invitationPagePath } from './invitation-surface'
import { inspectPendingMfa } from './mfa-pending-handler'
import type { OAuthCompletionInput } from './oauth-completion-input'
import type { ProductWebContext } from './product-web-context.server'
import { UpstreamOAuthError } from './upstream-oauth'

import 'server-only'

const REFRESH_COOKIE_NAME = 'refresh_token'
const OAUTH_ERROR_QUERY_PARAM = 'oauthError'

/** Server-only exchange after exact-Origin admission and bounded native form parsing.
 * The GET completion document does not call this operation or access credentials.
 * Invitation publication/recovery keeps the established atomic protocol.
 */
export async function handleOAuthExchange(
  request: Request,
  { ticket, locale }: OAuthCompletionInput,
  context: ProductWebContext
): Promise<NextResponse> {
  const refreshCookie =
    context?.frontend === 'admin' ? '__Host-amcore_admin_oauth_refresh' : REFRESH_COOKIE_NAME
  if (ticket) {
    const recovered = await recoverPublishedInvitedOAuth(request, ticket, context).catch(() => null)
    if (recovered) {
      const response = NextResponse.redirect(
        localizedFrontendUrl(
          context?.origin ?? invitationCanonicalOrigin(request.headers, request.url),
          coerceSupportedLocale(recovered.locale),
          invitationPagePath(`invite/flow/${recovered.flowId}`, context)
        ),
        303
      )
      clearTransientCookie(response, context)
      response.headers.set('cache-control', 'private, no-store')
      response.headers.set('referrer-policy', 'no-referrer')
      response.headers.set('x-robots-tag', 'noindex, nofollow')
      return response
    }
  }
  const refreshToken = (await cookies()).get(refreshCookie)?.value

  if (!ticket) {
    return failureRedirect(request, locale, undefined, context)
  }

  let pending: Awaited<ReturnType<typeof readBrowserAuthAttempt>>
  try {
    pending = await readBrowserAuthAttempt(request.headers, context)
  } catch (error) {
    return failureRedirect(request, locale, error, context)
  }
  if (pending && 'oauthTicketHash' in pending.record) {
    // Match the random one-use ticket, never a human password or reusable login proof.
    if (pending.record.oauthTicketHash !== createHash('sha256').update(ticket).digest('hex'))
      return failureRedirect(request, locale, undefined, context)
    if (pending.record.state === 'published' || pending.record.state === 'staged') {
      try {
        const probe = new URL(request.url)
        probe.search = new URLSearchParams({ operationId: pending.record.completionId }).toString()
        const source = new Headers(request.headers)
        source.set('x-amcore-mfa-flow', pending.record.id)
        const recovered = await inspectPendingMfa(new Request(probe, { headers: source }), context)
        const result = (await recovered.json()) as { publication?: string }
        if (!recovered.ok || result.publication !== 'confirmed')
          return failureRedirect(request, locale, undefined, context)
        const target = pending.record.flow.returnTo
        const response = NextResponse.redirect(
          localizedFrontendUrl(
            context.origin,
            target?.locale ?? coerceSupportedLocale(locale),
            pending.record.invitation
              ? invitationPagePath(`invite/flow/${pending.record.invitation.flowId}`, context)
              : target
                ? productAdminReturnPath(target)
                : context.entryPath
          ),
          303
        )
        for (const cookie of recovered.cookies.getAll()) response.cookies.set(cookie)
        clearTransientCookie(response, context)
        response.headers.set('cache-control', 'private, no-store')
        response.headers.set('referrer-policy', 'no-referrer')
        response.headers.set('x-robots-tag', 'noindex, nofollow')
        return response
      } catch (error) {
        return failureRedirect(request, locale, error, context)
      }
    }
    return failureRedirect(request, locale, undefined, context)
  }
  if (!refreshToken) return failureRedirect(request, locale, undefined, context)
  if (pending?.record.state === 'ready') {
    try {
      const completed = await handleBrowserOAuth(request, context, ticket, refreshToken)
      const result = (await completed.json()) as { kind?: string; flowBinding?: string }
      const returnTo = parseProductAdminReturn(
        completed.headers.get('x-amcore-oauth-return') ?? undefined
      )
      const target =
        completed.status === 202
          ? localizedFrontendUrl(
              context.origin,
              coerceSupportedLocale(locale),
              frontendAuthPath(context.frontend, '/mfa'),
              { flow: result.flowBinding! }
            )
          : localizedFrontendUrl(
              context.origin,
              returnTo?.locale ?? coerceSupportedLocale(locale),
              pending.record.invitation
                ? invitationPagePath(`invite/flow/${pending.record.invitation.flowId}`, context)
                : returnTo
                  ? productAdminReturnPath(returnTo)
                  : context.entryPath
            )
      const response = NextResponse.redirect(target, 303)
      for (const cookie of completed.cookies.getAll()) response.cookies.set(cookie)
      clearTransientCookie(response, context)
      response.headers.set('cache-control', 'private, no-store')
      response.headers.set('referrer-policy', 'no-referrer')
      response.headers.set('x-robots-tag', 'noindex, nofollow')
      return response
    } catch (error) {
      return failureRedirect(request, locale, error, context)
    }
  }

  // The retired browser exchange did not have a bound attempt. An old callback
  // must start again. Current and recoverable publications were handled above.
  return failureRedirect(request, locale, undefined, context)
}

function failureRedirect(
  request: Request,
  locale: string,
  error?: unknown,
  context?: ProductWebContext
): NextResponse {
  if (error) {
    const status = error instanceof UpstreamOAuthError ? error.status : undefined
    console.error('[bff] OAuth exchange failed', { status: status ?? 503 })
  }

  const url = context
    ? new URL(
        localizedFrontendUrl(context.origin, coerceSupportedLocale(locale), context.loginPath)
      )
    : new URL(`/${locale}/login`, request.url)
  const temporary = error instanceof ContextRequestError && [429, 503].includes(error.status)
  url.searchParams.set(
    OAUTH_ERROR_QUERY_PARAM,
    temporary ? AuthErrorCode.OAUTH_PROVIDER_ERROR : AuthErrorCode.OAUTH_TICKET_INVALID
  )

  const response = NextResponse.redirect(url, 303)
  response.headers.set('cache-control', 'private, no-store')
  response.headers.set('referrer-policy', 'no-referrer')
  response.headers.set('x-robots-tag', 'noindex, nofollow')
  if (!temporary) clearTransientCookie(response, context)
  return response
}

function clearTransientCookie(response: NextResponse, context?: ProductWebContext) {
  if (context?.frontend === 'admin')
    response.cookies.set('__Host-amcore_admin_oauth_refresh', '', {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
      maxAge: 0,
    })
  else
    response.cookies.set(REFRESH_COOKIE_NAME, '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: 0,
    })
}
