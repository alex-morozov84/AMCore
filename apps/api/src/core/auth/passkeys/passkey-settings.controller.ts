import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import type { Request } from 'express'
import { z } from 'zod'

import {
  AuthType,
  passkeyAccountPasswordSchema,
  passkeyNameSchema,
  type RequestPrincipal,
  resetPasswordSchema,
} from '@amcore/shared'

import { createSchemaDto } from '../../../common/schemas/schema-dto.js'
import { SchemaResponse } from '../../../common/schemas/schema-response.js'
import { resolveVerifiedVisitorIp } from '../../../common/utils/verified-visitor-ip.js'
import { EnvService } from '../../../env/env.service.js'
import { Auth } from '../decorators/auth.decorator.js'
import { CurrentUser } from '../decorators/current-user.decorator.js'
import { MfaSourceLimiterService } from '../mfa/mfa-source-limiter.service.js'
import {
  OrganizationContextBoundary,
  RequestContextPolicy,
} from '../organization-context/request-context-policy.js'

import { passkeyBrowser } from './passkey-context.js'
import { PasskeyEmailCompletionService } from './passkey-email-completion.service.js'
import type {
  PasskeyInventory,
  PasskeyOptions,
  PasskeyProofOutcome,
  SavedPasskey,
} from './passkey-openapi.js'
import {
  PasskeyInventoryResponse,
  PasskeyOptionsResponse,
  PasskeyProofResponse,
  SavedPasskeyResponse,
} from './passkey-openapi.js'
import { passkeyIntent, PasskeySettingsService } from './passkey-settings.service.js'
import {
  changedPasskey,
  verifyPasskeyLoginSchema,
  verifyPasskeyRegistrationSchema,
} from './passkey-wire.js'

const password = passkeyAccountPasswordSchema
const add = z.object({ name: passkeyNameSchema, password }).strict()
const rename = z.object({ id: z.uuid(), name: passkeyNameSchema }).strict()
const revoke = z.object({ id: z.uuid(), password, endSessions: z.boolean() }).strict()

const PasskeyIntentBody = createSchemaDto(passkeyIntent, 'PasskeyIntentBody')
const VerifyPasskeyAssertionBody = createSchemaDto(
  verifyPasskeyLoginSchema,
  'VerifyPasskeyAssertionBody'
)
const PasskeyAddBody = createSchemaDto(add, 'PasskeyAddBody')
const VerifyPasskeyAttestationBody = createSchemaDto(
  verifyPasskeyRegistrationSchema,
  'VerifyPasskeyAttestationBody'
)
const PasskeyRenameBody = createSchemaDto(rename, 'PasskeyRenameBody')
const PasskeyRevokeBody = createSchemaDto(revoke, 'PasskeyRevokeBody')
const PasskeyResetBody = createSchemaDto(resetPasswordSchema, 'PasskeyResetBody')

@ApiTags('auth')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Invalid proof or session' })
@ApiResponse({ status: 403, description: 'Additional account confirmation required' })
@ApiResponse({
  status: 429,
  description: 'Request budget exhausted',
  headers: { 'Retry-After': { schema: { type: 'integer' } } },
})
@ApiResponse({ status: 409, description: 'Passkey or browser context changed' })
@OrganizationContextBoundary({ apiRoots: [] })
@Controller('auth/passkeys')
@Auth(AuthType.Bearer)
export class PasskeySettingsController {
  constructor(
    private readonly env: EnvService,
    private readonly settings: PasskeySettingsService,
    private readonly limiter: MfaSourceLimiterService,
    private readonly completion: PasskeyEmailCompletionService
  ) {}

  @Post('settings/list')
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(200)
  @ApiOperation({ summary: 'List the current account’s Passkeys' })
  @SchemaResponse({
    type: PasskeyInventoryResponse,
    status: 200,
    description: 'Passkey names and timestamps',
  })
  list(@Req() req: Request, @CurrentUser() user: RequestPrincipal): Promise<PasskeyInventory> {
    return this.settings.list(user, passkeyBrowser(req, this.env))
  }

  @Post('settings/proof/options')
  @ApiBody({ type: PasskeyIntentBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(200)
  @ApiOperation({ summary: 'Prepare a Passkey confirmation for the current browser session' })
  @SchemaResponse({
    type: PasskeyOptionsResponse,
    status: 200,
    description: 'WebAuthn confirmation options',
  })
  async proofOptions(
    @Req() req: Request,
    @CurrentUser() user: RequestPrincipal,
    @Body() input: unknown
  ): Promise<PasskeyOptions> {
    if (!this.env.get('PASSKEYS_CONFIGURED')) throw changedPasskey()
    const browser = passkeyBrowser(req, this.env)
    await this.budget('start', req, user.sub, browser.browser.contextId)
    return this.settings.proofOptions(user, browser, parse(passkeyIntent, input))
  }

  @Post('settings/proof/verify')
  @ApiBody({ type: VerifyPasskeyAssertionBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(200)
  @ApiOperation({ summary: 'Verify a Passkey confirmation for an exact account operation' })
  @SchemaResponse({
    type: PasskeyProofResponse,
    status: 200,
    description: 'Completed proof or options for adding a key',
  })
  async proofVerify(
    @Req() req: Request,
    @CurrentUser() user: RequestPrincipal,
    @Body() input: unknown
  ): Promise<PasskeyProofOutcome> {
    if (!this.env.get('PASSKEYS_CONFIGURED')) throw changedPasskey()
    const browser = passkeyBrowser(req, this.env)
    await this.budget('verify', req, user.sub, browser.browser.contextId)
    return this.settings.proofVerify(user, browser, parse(verifyPasskeyLoginSchema, input))
  }

  @Post('settings/add/options')
  @ApiBody({ type: PasskeyAddBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(200)
  @ApiOperation({ summary: 'Authorize the addition of a Passkey and prepare creation options' })
  @SchemaResponse({
    type: PasskeyOptionsResponse,
    status: 200,
    description: 'WebAuthn creation options and one-time attempt ID',
  })
  async options(
    @Req() req: Request,
    @CurrentUser() user: RequestPrincipal,
    @Body() input: unknown
  ): Promise<PasskeyOptions> {
    if (!this.env.get('PASSKEYS_CONFIGURED')) throw changedPasskey()
    const browser = passkeyBrowser(req, this.env)
    await this.budget('start', req, user.sub, browser.browser.contextId)
    return this.settings.beginAdd(user, browser, parse(add, input), this.source(req))
  }

  @Post('settings/add/verify')
  @ApiBody({ type: VerifyPasskeyAttestationBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(200)
  @ApiOperation({ summary: 'Verify and save a Passkey for the current browser session' })
  @ApiResponse({
    status: 409,
    description: 'Passkey confirmation expired or browser context changed',
  })
  @SchemaResponse({ type: SavedPasskeyResponse, status: 200, description: 'Saved Passkey summary' })
  async verify(
    @Req() req: Request,
    @CurrentUser() user: RequestPrincipal,
    @Body() input: unknown
  ): Promise<SavedPasskey> {
    if (!this.env.get('PASSKEYS_CONFIGURED')) throw changedPasskey()
    const browser = passkeyBrowser(req, this.env)
    await this.budget('verify', req, user.sub, browser.browser.contextId)
    return this.settings.finishAdd(user, browser, parse(verifyPasskeyRegistrationSchema, input))
  }

  @Post('settings/rename')
  @ApiBody({ type: PasskeyRenameBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(204)
  @ApiOperation({ summary: 'Change the account label of a Passkey' })
  @ApiResponse({ status: 204, description: 'Passkey label saved' })
  rename(
    @Req() req: Request,
    @CurrentUser() user: RequestPrincipal,
    @Body() input: unknown
  ): Promise<void> {
    const { id, name } = parse(rename, input)
    return this.settings.rename(user, passkeyBrowser(req, this.env), id, name)
  }

  @Post('settings/revoke')
  @ApiBody({ type: PasskeyRevokeBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(204)
  @ApiOperation({ summary: 'Revoke a Passkey and optionally end all active sessions' })
  @ApiResponse({ status: 204, description: 'Passkey revoked' })
  async revoke(
    @Req() req: Request,
    @CurrentUser() user: RequestPrincipal,
    @Body() input: unknown
  ): Promise<void> {
    const browser = passkeyBrowser(req, this.env)
    await this.budget('verify', req, user.sub, browser.browser.contextId)
    return this.settings.revoke(user, browser, parse(revoke, input), this.source(req))
  }

  @Post('settings/first-password')
  @ApiBody({ type: PasskeyResetBody })
  @RequestContextPolicy({ kind: 'personal' })
  @HttpCode(204)
  @ApiOperation({
    summary: 'Set the first password from the current session’s Passkey and email proof',
  })
  @ApiResponse({
    status: 204,
    description: 'Password saved, Passkeys retained, prior sessions revoked',
  })
  async firstPassword(
    @Req() req: Request,
    @CurrentUser() user: RequestPrincipal,
    @Body() input: unknown
  ): Promise<void> {
    const browser = passkeyBrowser(req, this.env)
    await this.budget('verify', req, user.sub, browser.browser.contextId)
    const body = parse(resetPasswordSchema, input)
    return this.completion.firstPassword(user, browser, body.token, body.password)
  }

  private async budget(
    kind: 'start' | 'verify',
    req: Request,
    account: string,
    context: string
  ): Promise<void> {
    await this.limiter.consume(kind, `settings-passkey:source:${this.source(req)}`)
    await this.limiter.consume(kind, `settings-passkey:account:${account}`)
    await this.limiter.consume(kind, `settings-passkey:browser:${context}`)
  }

  private source(req: Request): string {
    return resolveVerifiedVisitorIp(req, this.env) ?? req.ip ?? req.socket?.remoteAddress ?? ''
  }
}

function parse<Schema extends z.ZodType>(schema: Schema, input: unknown): z.infer<Schema> {
  const value = schema.safeParse(input)
  if (!value.success) throw changedPasskey()
  return value.data
}
