import { NextResponse } from 'next/server'

import { fetchBackendResponse, getBackendBaseUrl } from '../backend-transport'

import { readBrowserAuthAttempt } from './browser-auth-attempt'
import { postBrowserAuth } from './browser-auth-upstream'
import { changedBrowserContext, privateBrowserHeaders } from './browser-binding.server'
import { stageIssuedBrowserLogin } from './browser-login-handler'
import { prepareBrowserRegistration } from './browser-registration'
import type { ProductWebContext } from './product-web-context.server'
import { sessionMetadataHeaders } from './session-metadata-headers'

import 'server-only'

const paths = {
  mailOptions: '/auth/passkeys/mail/options',
  recoverKey: '/auth/passkeys/mail/recover-key',
  recoverPassword: '/auth/passkeys/mail/recover-password',
  completeSignup: '/auth/passkeys/mail/complete-signup',
} as const

export async function handlePasskeyMail(
  request: Request,
  context: ProductWebContext,
  action: 'requestSignup' | keyof typeof paths,
  input: unknown
) {
  if (action === 'requestSignup') {
    if (context.audience !== 'product' || context.frontend !== 'site') throw changedBrowserContext()
    const result = await fetchBackendResponse(
      `${getBackendBaseUrl()}/api/v1/auth/passkeys/mail/signup`,
      request.headers,
      {
        method: 'POST',
        cache: 'no-store',
        signal: AbortSignal.timeout(9000),
        headers: {
          ...context.apiHeaders,
          ...privateBrowserHeaders(context.audience),
          ...sessionMetadataHeaders(request.headers),
          'content-type': 'application/json',
        },
        body: JSON.stringify(input),
      }
    )
    const headers = new Headers()
    for (const name of ['content-type', 'retry-after']) {
      const value = result.headers.get(name)
      if (value) headers.set(name, value)
    }
    return new NextResponse(result.body, { status: result.status, headers })
  }
  if (action === 'completeSignup') {
    const registration = await prepareBrowserRegistration(request, context)
    const result = await postBrowserAuth(
      request,
      context,
      registration.previous,
      paths.completeSignup,
      input,
      registration.intent.continuation,
      undefined,
      undefined,
      registration.intent
    )
    return stageIssuedBrowserLogin(
      request,
      context,
      registration.handle,
      registration.record,
      result,
      201
    )
  }
  const attempt = await readBrowserAuthAttempt(request.headers, context)
  if (
    !attempt ||
    attempt.record.state !== 'ready' ||
    attempt.record.intent !==
      (action === 'mailOptions' &&
      typeof input === 'object' &&
      input &&
      'purpose' in input &&
      input.purpose === 'signup'
        ? 'register'
        : 'recover') ||
    attempt.record.invitation ||
    request.headers.get('x-amcore-login-attempt') !== attempt.record.id
  )
    throw changedBrowserContext()
  const result = await postBrowserAuth(request, context, attempt.record, paths[action], input)
  return result.status === 204
    ? new NextResponse(null, { status: 204 })
    : NextResponse.json(result.body)
}
