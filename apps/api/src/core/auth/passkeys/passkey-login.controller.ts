import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common'
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import type { Request } from 'express'

import { AuthType, type PasswordLoginPending } from '@amcore/shared'

import { createSchemaDto } from '../../../common/schemas/schema-dto.js'
import { SchemaResponse } from '../../../common/schemas/schema-response.js'
import {
  resolveSessionIpAddress,
  resolveVerifiedVisitorIp,
} from '../../../common/utils/verified-visitor-ip.js'
import { EnvService } from '../../../env/env.service.js'
import { PrismaService } from '../../../prisma/index.js'
import { Auth } from '../decorators/auth.decorator.js'
import { parseBrowserReturnProof } from '../mfa/browser-return-transition.js'
import { MfaSourceLimiterService } from '../mfa/mfa-source-limiter.service.js'
import {
  OrganizationContextBoundary,
  RequestContextPolicy,
} from '../organization-context/request-context-policy.js'
import { PasswordLoginService } from '../password-login.service.js'

import { beginPasskeyAttempt } from './passkey-attempt.js'
import { passkeyBrowser, passkeyContext } from './passkey-context.js'
import { verifyPasskeyLogin } from './passkey-login-proof.js'
import type { PasskeyCapabilities, PasskeyOptions } from './passkey-openapi.js'
import {
  PasskeyCapabilitiesResponse,
  PasskeyOptionsResponse,
  PasskeyPendingResponse,
} from './passkey-openapi.js'
import { activePasskeySite } from './passkey-policy.js'
import { changedPasskey, verifyPasskeyLoginSchema } from './passkey-wire.js'

const VerifyPasskeyAssertionBody = createSchemaDto(
  verifyPasskeyLoginSchema,
  'VerifyPasskeyAssertionBody'
)

@ApiTags('auth')
@OrganizationContextBoundary({ apiRoots: [] })
@Controller('auth/passkeys')
@Auth(AuthType.None)
export class PasskeyLoginController {
  constructor(
    private readonly env: EnvService,
    private readonly prisma: PrismaService,
    private readonly limiter: MfaSourceLimiterService,
    private readonly logins: PasswordLoginService
  ) {}

  @Post('capabilities')
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(200)
  @ApiOperation({ summary: 'Read Passkey capabilities for the verified browser surface' })
  @SchemaResponse({
    type: PasskeyCapabilitiesResponse,
    status: 200,
    description: 'Current Passkey capability for this origin',
  })
  @ApiResponse({ status: 409, description: 'Browser context changed' })
  async capabilities(@Req() req: Request): Promise<PasskeyCapabilities> {
    const { origin, transport } = passkeyContext(req, this.env)
    const site = this.env.get('PASSKEYS_CONFIGURED')
      ? await activePasskeySite(this.prisma, transport.audience, origin)
      : null
    return {
      enabled: !!site,
      generation: site?.generation ?? null,
      registrationMode: site?.registrationMode ?? 'password',
    }
  }

  @Post('login/options')
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(200)
  @ApiOperation({ summary: 'Prepare discovery of a Passkey in an independent browser sign-in' })
  @SchemaResponse({
    type: PasskeyOptionsResponse,
    status: 200,
    description: 'WebAuthn request options and one-time attempt ID',
  })
  @ApiResponse({ status: 409, description: 'Browser context changed' })
  @ApiResponse({ status: 429, description: 'Start budget exhausted' })
  async options(@Req() req: Request): Promise<PasskeyOptions> {
    if (!this.env.get('PASSKEYS_CONFIGURED')) throw changedPasskey()
    const request = passkeyBrowser(req, this.env)
    await this.limiter.consume('start', `passkey:${this.source(req)}`)
    await this.limiter.consume('start', `passkey-browser:${request.browser.contextId}`)
    return this.prisma.$transaction((tx) => beginPasskeyAttempt(tx, request, 'login'))
  }

  @Post('login/verify')
  @ApiBody({ type: VerifyPasskeyAssertionBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(202)
  @ApiOperation({ summary: 'Verify a Passkey and continue sign-in in the existing browser flow' })
  @SchemaResponse({
    type: PasskeyPendingResponse,
    status: 202,
    description: 'Restricted sign-in continuation, not a session',
  })
  @ApiResponse({ status: 401, description: 'Invalid Passkey proof' })
  @ApiResponse({ status: 409, description: 'Browser context changed' })
  @ApiResponse({ status: 429, description: 'Verification budget exhausted' })
  async verify(@Req() req: Request, @Body() input: unknown): Promise<PasswordLoginPending> {
    if (!this.env.get('PASSKEYS_CONFIGURED')) throw changedPasskey()
    const request = passkeyBrowser(req, this.env)
    const returnProof = parseBrowserReturnProof(req.headers['x-amcore-return-proof'])
    const source = this.source(req)
    await this.limiter.consume('verify', `passkey:${source}`)
    await this.limiter.consume('verify', `passkey-browser:${request.browser.contextId}`)
    const body = verifyPasskeyLoginSchema.safeParse(input)
    if (!body.success) throw changedPasskey()
    const result = await this.logins.beginPasskey(
      await verifyPasskeyLogin(this.prisma, request, body.data),
      {
        frame: { kind: 'browser', binding: request.browser, returnProof },
        source,
        userAgent: req.headers['user-agent'],
        ipAddress: resolveSessionIpAddress(req, this.env),
      }
    )
    if (result.kind !== 'pending') throw changedPasskey()
    return result.body
  }

  private source(req: Request): string {
    return resolveVerifiedVisitorIp(req, this.env) ?? req.ip ?? req.socket?.remoteAddress ?? ''
  }
}
