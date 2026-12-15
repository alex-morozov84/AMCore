import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common'
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import type { Request, Response } from 'express'
import { z } from 'zod'

import {
  AuthType,
  type PasswordLoginResponse,
  registerSchema,
  resetPasswordSchema,
} from '@amcore/shared'

import { createSchemaDto } from '../../../common/schemas/schema-dto.js'
import { SchemaResponse } from '../../../common/schemas/schema-response.js'
import {
  resolveSessionIpAddress,
  resolveVerifiedVisitorIp,
} from '../../../common/utils/verified-visitor-ip.js'
import { EnvService } from '../../../env/env.service.js'
import { browserFrontendContext } from '../../frontend-context/frontend-context.service.js'
import { AuthService } from '../auth.service.js'
import { Auth } from '../decorators/auth.decorator.js'
import { registrationBrowserIntent } from '../mfa/mfa-registration-publication.js'
import { MfaSourceLimiterService } from '../mfa/mfa-source-limiter.service.js'
import {
  OrganizationContextBoundary,
  RequestContextPolicy,
} from '../organization-context/request-context-policy.js'

import { passkeyBrowser, passkeyContext } from './passkey-context.js'
import { PasskeyEmailCompletionService } from './passkey-email-completion.service.js'
import { PasskeyMailService } from './passkey-mail.service.js'
import type { PasskeyOptions } from './passkey-openapi.js'
import { PasskeyOptionsResponse, PasskeySignupResponse } from './passkey-openapi.js'
import { changedPasskey, verifyPasskeyRegistrationSchema } from './passkey-wire.js'

const signup = registerSchema.omit({ password: true }).strict()
const options = z
  .object({
    token: resetPasswordSchema.shape.token,
    purpose: z.enum(['signup', 'loss']),
  })
  .strict()

const PasskeySignupBody = createSchemaDto(signup, 'PasskeySignupBody')
const PasskeyMailOptionsBody = createSchemaDto(options, 'PasskeyMailOptionsBody')
const VerifyPasskeyAttestationBody = createSchemaDto(
  verifyPasskeyRegistrationSchema,
  'VerifyPasskeyAttestationBody'
)
const PasskeyResetBody = createSchemaDto(resetPasswordSchema, 'PasskeyResetBody')

@ApiTags('auth')
@OrganizationContextBoundary({ apiRoots: [] })
@Controller('auth/passkeys/mail')
@Auth(AuthType.None)
@ApiResponse({ status: 409, description: 'Mail intent or browser context changed' })
@ApiResponse({ status: 401, description: 'Invalid or expired email link' })
@ApiResponse({ status: 429, description: 'Source budget exhausted' })
export class PasskeyMailController {
  constructor(
    private readonly env: EnvService,
    private readonly mail: PasskeyMailService,
    private readonly completion: PasskeyEmailCompletionService,
    private readonly auth: AuthService,
    private readonly limiter: MfaSourceLimiterService
  ) {}

  @Post('signup')
  @ApiBody({ type: PasskeySignupBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(204)
  @ApiOperation({ summary: 'Request a Passkey registration email' })
  @ApiResponse({ status: 204, description: 'Signup request processed' })
  async signup(@Req() req: Request, @Body() input: unknown): Promise<void> {
    const { origin, transport } = passkeyContext(req, this.env)
    if (transport.audience !== 'product' || browserFrontendContext(req)?.frontend !== 'site')
      throw changedPasskey()
    await this.budget(req)
    await this.mail.signup(parse(signup, input), origin)
  }

  @Post('options')
  @ApiBody({ type: PasskeyMailOptionsBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(200)
  @ApiOperation({ summary: 'Prepare a Passkey from an email registration or recovery intent' })
  @SchemaResponse({
    type: PasskeyOptionsResponse,
    status: 200,
    description: 'WebAuthn creation options',
  })
  async options(@Req() req: Request, @Body() input: unknown): Promise<PasskeyOptions> {
    const request = passkeyBrowser(req, this.env)
    const { purpose, token } = parse(options, input)
    if (purpose === 'signup' && browserFrontendContext(req)?.frontend !== 'site')
      throw changedPasskey()
    await this.budget(req, request.browser.contextId)
    return this.completion.options(request, token, purpose)
  }

  @Post('complete-signup')
  @ApiBody({ type: VerifyPasskeyAttestationBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a Passkey account and prepare its first browser session' })
  @SchemaResponse({
    type: PasskeySignupResponse,
    status: 201,
    description: 'Registration publication for the verified browser',
  })
  async completeSignup(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() input: unknown
  ): Promise<PasswordLoginResponse> {
    const request = passkeyBrowser(req, this.env)
    const intent = registrationBrowserIntent(req)
    if (
      !intent ||
      request.browser.audience !== 'product' ||
      browserFrontendContext(req)?.frontend !== 'site'
    )
      throw changedPasskey()
    await this.budget(req, request.browser.contextId)
    const { user, issued } = await this.completion.signup(
      request,
      parse(verifyPasskeyRegistrationSchema, input),
      intent,
      {
        userAgent: req.headers['user-agent'],
        ipAddress: resolveSessionIpAddress(req, this.env),
      }
    )
    const account = await this.auth.getUserById(user.id)
    if (!account) throw changedPasskey()
    res.cookie('refresh_token', issued.refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
    })
    return { user: account, accessToken: issued.accessToken, publication: issued.publication }
  }

  @Post('recover-key')
  @ApiBody({ type: VerifyPasskeyAttestationBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(204)
  @ApiOperation({ summary: 'Replace lost Passkeys after verified email recovery' })
  @ApiResponse({ status: 204, description: 'New Passkey saved; old Passkeys and sessions revoked' })
  async recoverKey(@Req() req: Request, @Body() input: unknown): Promise<void> {
    const request = passkeyBrowser(req, this.env)
    await this.budget(req, request.browser.contextId)
    return this.completion.recoveryKey(request, parse(verifyPasskeyRegistrationSchema, input))
  }

  @Post('recover-password')
  @ApiBody({ type: PasskeyResetBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(204)
  @ApiOperation({ summary: 'Set a password after verified email recovery for lost Passkeys' })
  @ApiResponse({ status: 204, description: 'Password saved; old Passkeys and sessions revoked' })
  async recoverPassword(@Req() req: Request, @Body() input: unknown): Promise<void> {
    const request = passkeyBrowser(req, this.env)
    await this.budget(req, request.browser.contextId)
    const { token, password } = parse(resetPasswordSchema, input)
    return this.completion.recoveryPassword(request, token, password)
  }

  private async budget(req: Request, context?: string): Promise<void> {
    const source =
      resolveVerifiedVisitorIp(req, this.env) ?? req.ip ?? req.socket?.remoteAddress ?? ''
    await this.limiter.consume('verify', `passkey-mail:${source}`)
    if (context) await this.limiter.consume('verify', `passkey-mail-browser:${context}`)
  }
}

function parse<Schema extends z.ZodType>(schema: Schema, input: unknown): z.infer<Schema> {
  const value = schema.safeParse(input)
  if (!value.success) throw changedPasskey()
  return value.data
}
