import { AuthErrorCode, changePasswordSchema } from '@amcore/shared'

import { fetchBackendResponse, getBackendBaseUrl } from '../backend-transport'

import { apiErrorResponse, zodValidationErrors } from './api-error-response'
import { authFailureResponse } from './auth-failure-response'
import {
  browserSessionHeaders,
  createBrowserBindingVerifier,
  readBrowserCapability,
} from './browser-binding.server'
import { readContextJson } from './context-body-budget'
import {
  captureContextSession,
  CONTEXT_SESSION_HEADER,
  freshContextSession,
} from './context-session'
import {
  frontendApiHeaders,
  isProductMutationTrusted,
  type ProductWebContext,
} from './product-web-context.server'
import { forwardResponseHeaders } from './proxy-headers'
import { createUpstreamRefresh } from './upstream-refresh'

import 'server-only'

export async function handleChangePassword(
  request: Request,
  context: ProductWebContext
): Promise<Response> {
  if (!isProductMutationTrusted(request, context)) {
    return apiErrorResponse(request, {
      statusCode: 403,
      message: 'Request origin rejected',
      errorCode: AuthErrorCode.AUTH_ORIGIN_REJECTED,
    })
  }
  const deps = {
    store: context.store,
    lock: context.lock,
    expectedAudience: context.audience,
    upstreamRefresh: createUpstreamRefresh(request.headers, context),
    verifyBinding: createBrowserBindingVerifier(request.headers, context.audience),
  }
  try {
    const input = changePasswordSchema.safeParse(await readContextJson(request.body, 16_384))
    if (!input.success) {
      return apiErrorResponse(request, {
        statusCode: 400,
        message: 'Validation failed',
        errors: zodValidationErrors(input.error),
      })
    }
    const captured = await captureContextSession(
      readBrowserCapability(request.headers, context.cookieName) ?? undefined,
      deps,
      request.headers.get(CONTEXT_SESSION_HEADER) ?? undefined
    )
    const session = await freshContextSession(captured, deps)
    const headers = frontendApiHeaders(context, {
      ...browserSessionHeaders(request.headers, context.audience, session),
      Authorization: `Bearer ${session.accessToken}`,
      'Content-Type': 'application/json',
    })
    const response = await fetchBackendResponse(
      `${getBackendBaseUrl()}/api/v1/auth/change-password`,
      request.headers,
      { method: 'POST', headers, body: JSON.stringify(input.data) }
    )
    if (response.status === 204) {
      // A replacement login has its own handle. Never send Set-Cookie here.
      await context.store.delete(captured.sessionId).catch(() => {
        console.error('[bff] revoked password-change vault cleanup unavailable')
      })
    }
    return new Response(response.body, {
      status: response.status,
      headers: forwardResponseHeaders(response.headers),
    })
  } catch (error) {
    return authFailureResponse(request, error)
  }
}
