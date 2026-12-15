import { NextResponse } from 'next/server'
import { AuthErrorCode, mfaStepUpCommandSchema } from '@amcore/shared'
import { z } from 'zod'

import { fetchBackendResponse, getBackendBaseUrl } from '../backend-transport'
import { resolveConsoleAccessToken } from '../console/authenticated-proxy'
import { parseRetryAfterSeconds } from '../retry-after'

import { privateBrowserHeaders } from './browser-binding.server'
import { handleBrowserPasskey } from './browser-login-handler'
import { readContextJson } from './context-body-budget'
import { ContextRequestError } from './context-errors'
import { settingsSource } from './mfa-settings-handler'
import { completeSourceReauthentication, startSourceReauthentication } from './mfa-source-operation'
import { handlePasskeyMail } from './passkey-mail-handler'
import { isProductMutationTrusted, type ProductWebContext } from './product-web-context.server'
import { sessionMetadataHeaders } from './session-metadata-headers'

import 'server-only'

const settingsActions = {
  list: 'settings/list',
  addOptions: 'settings/add/options',
  addVerify: 'settings/add/verify',
  rename: 'settings/rename',
  revoke: 'settings/revoke',
  proofOptions: 'settings/proof/options',
  proofVerify: 'settings/proof/verify',
  firstPassword: 'settings/first-password',
} as const

const bodySchema = z
  .object({
    action: z.enum([
      'loginOptions',
      'loginVerify',
      'list',
      'addOptions',
      'addVerify',
      'rename',
      'revoke',
      'requestSignup',
      'mailOptions',
      'completeSignup',
      'recoverKey',
      'recoverPassword',
      'proofOptions',
      'proofVerify',
      'firstPassword',
      'stepUpProof',
    ]),
    input: z.unknown().optional(),
    proofWindowSeconds: z.number().int().min(1).max(600).optional(),
  })
  .strict()

const capabilitiesSchema = z.object({
  enabled: z.boolean(),
  generation: z.number().int().nullable(),
  registrationMode: z.enum(['password', 'passkey']),
})

const disabled = { enabled: false, generation: null, registrationMode: 'password' as const }

export function passkeysConfigured(): boolean {
  return process.env.PASSKEYS_CONFIGURED === 'true'
}

export async function readPasskeyCapabilities(headers: Headers, context: ProductWebContext) {
  if (!passkeysConfigured()) return disabled
  try {
    const response = await fetchBackendResponse(
      `${getBackendBaseUrl()}/api/v1/auth/passkeys/capabilities`,
      headers,
      {
        method: 'POST',
        cache: 'no-store',
        signal: AbortSignal.timeout(3000),
        headers: {
          ...context.apiHeaders,
          ...privateBrowserHeaders(context.audience),
          origin: context.origin,
        },
      }
    )
    if (response.ok) return capabilitiesSchema.parse(await readContextJson(response.body, 1024))
  } catch {
    // A capabilities read cannot authorize a command or delay the existing sign-in paths.
  }
  return disabled
}

export async function handlePasskey(
  request: Request,
  context: ProductWebContext,
  consoleStepUp = false
) {
  if (
    !isProductMutationTrusted(request, context) ||
    request.headers.get('origin') !== context.origin
  )
    throw new ContextRequestError(403, 'AUTH_ORIGIN_REJECTED')
  if (
    new URL(request.url).search ||
    !/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')
  )
    throw new ContextRequestError(400, 'BAD_REQUEST')
  const parsed = bodySchema.safeParse(await readContextJson(request.body, 16384))
  if (!parsed.success) throw new ContextRequestError(400, 'BAD_REQUEST')
  const { action, input, proofWindowSeconds } = parsed.data
  if (action === 'loginOptions' || action === 'loginVerify')
    return handleBrowserPasskey(request, context, input, action === 'loginVerify')
  if (
    action === 'requestSignup' ||
    action === 'mailOptions' ||
    action === 'completeSignup' ||
    action === 'recoverKey' ||
    action === 'recoverPassword'
  )
    return handlePasskeyMail(request, context, action, input)
  const source = await settingsSource(request, context)
  if (request.headers.get('x-amcore-context-session') !== source.contextSession)
    throw new ContextRequestError(
      409,
      consoleStepUp ? 'AUTH_CONTEXT_CHANGED' : 'CONTEXT_SESSION_CHANGED'
    )
  const exactSource = { ...source, token: source.entry.accessToken }
  if (action === 'stepUpProof') {
    const command = mfaStepUpCommandSchema.safeParse(input)
    if (!command.success) throw new ContextRequestError(400, 'BAD_REQUEST')
    const result = await completeSourceReauthentication(request, exactSource, command.data)
    return result
      ? NextResponse.json(result, { status: 202 })
      : new NextResponse(null, { status: 204 })
  }
  const post = (path: string, value: unknown) =>
    fetchBackendResponse(`${getBackendBaseUrl()}/api/v1${path}`, request.headers, {
      method: 'POST',
      cache: 'no-store',
      signal: AbortSignal.timeout(9000),
      headers: {
        ...context.apiHeaders,
        origin: context.origin,
        ...source.bindingHeaders,
        ...sessionMetadataHeaders(request.headers),
        authorization: `Bearer ${source.entry.accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(value ?? {}),
    })
  const response = await post(`/auth/passkeys/${settingsActions[action]}`, input)
  if (response.status === 204) return new NextResponse(null, { status: 204 })
  const body = await readContextJson(response.body, 16384)
  if (response.ok) {
    if (
      action === 'proofVerify' &&
      body &&
      typeof body === 'object' &&
      'kind' in body &&
      (body.kind === 'settings_confirmation' ||
        (consoleStepUp && body.kind === 'reauthenticate')) &&
      'secondFactorMissing' in body &&
      body.secondFactorMissing === true
    ) {
      if (body.kind === 'settings_confirmation')
        return NextResponse.json(await startSourceReauthentication(request, exactSource), {
          status: 202,
        })
      const current = await resolveConsoleAccessToken(request)
      if ('failure' in current) return current.failure
      if (
        Object.entries(source.bindingHeaders).some(
          ([key, value]) => current.bindingHeaders[key] !== value
        )
      )
        throw new ContextRequestError(409, 'AUTH_CONTEXT_CHANGED')
      return NextResponse.json(
        await startSourceReauthentication(request, current, proofWindowSeconds),
        { status: 202 }
      )
    }
    return NextResponse.json(body)
  }
  if (
    (action === 'addOptions' || action === 'revoke') &&
    response.status === 403 &&
    z.object({ errorCode: z.literal(AuthErrorCode.STEP_UP_REQUIRED) }).safeParse(body).success
  ) {
    const credential = z.object({ password: z.string() }).safeParse(input)
    if (credential.success) {
      // The API already verified the operation's password before refusing the missing factor.
      const primary = await post('/auth/step-up', credential.data)
      if (primary.ok)
        return NextResponse.json(await startSourceReauthentication(request, exactSource), {
          status: 202,
        })
      const headers = new Headers({ 'content-type': 'application/json' })
      const retryAfter = primary.headers.get('retry-after')
      if (retryAfter) headers.set('retry-after', retryAfter)
      return new NextResponse(primary.body, { status: primary.status, headers })
    }
  }
  const codes: readonly string[] = Object.values(AuthErrorCode)
  if (
    body &&
    typeof body === 'object' &&
    'errorCode' in body &&
    typeof body.errorCode === 'string' &&
    codes.includes(body.errorCode)
  )
    return NextResponse.json(body, {
      status: response.status,
      headers: response.headers.has('retry-after')
        ? { 'retry-after': response.headers.get('retry-after')! }
        : undefined,
    })
  throw new ContextRequestError(
    response.status,
    'SERVICE_UNAVAILABLE',
    parseRetryAfterSeconds(response.headers)
  )
}
