import { jest } from '@jest/globals'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'

import {
  AuthErrorCode,
  DEFAULT_LOCALE,
  localePathPrefix,
  type OAuthTokens,
  type OAuthUserProfile,
  SERVED_LOCALES,
} from '@amcore/shared'

import { hashOAuthStateNonce } from '../src/core/auth/oauth/oauth-nonce'
import { type OAuthStateData, OAuthStateService } from '../src/core/auth/oauth/oauth-state.service'
import { OAuthProviderFactory } from '../src/core/auth/oauth/providers/oauth-provider.factory'
import type { OAuthProvider } from '../src/core/auth/oauth/providers/oauth-provider.interface'
import { EmailService } from '../src/infrastructure/email/index.js'
import type { PrismaService } from '../src/prisma'

import { cleanDatabase, type E2ETestContext, teardownE2ETest } from './helpers'
import { setupWithOpenSignup } from './open-signup.fixture.js'

/**
 * Mock OAuth provider registered under 'google' name
 * so OAuthAccount rows use the valid Prisma enum value GOOGLE.
 */
function createMockProvider(profile?: Partial<OAuthUserProfile>): OAuthProvider {
  const defaultProfile: OAuthUserProfile = {
    providerId: 'oauth-uid-123',
    provider: 'google',
    email: 'oauth-user@example.com',
    emailVerified: true,
    displayName: 'OAuth User',
    avatarSourceUrl: null,
    ...profile,
  }

  return {
    name: 'google',
    getAuthorizationURL: async (state: string): Promise<URL> =>
      new URL(`https://mock-oauth.example.com/authorize?state=${state}`),
    exchangeCode: async (): Promise<OAuthTokens> => ({ accessToken: 'mock-access-token' }),
    getUserProfile: async (): Promise<OAuthUserProfile> => defaultProfile,
  }
}

function extractRefreshCookie(header: string | string[] | undefined): string {
  const cookies = Array.isArray(header) ? header : header ? [header] : []
  const refreshCookie = cookies.find((cookie) => cookie.startsWith('refresh_token='))
  if (!refreshCookie) throw new Error('refresh_token cookie not found')
  return refreshCookie.split(';')[0]!
}

function extractTicket(location: string | undefined): string {
  if (!location) throw new Error('redirect location not found')
  const url = new URL(location)
  const ticket = url.searchParams.get('ticket')
  if (!ticket) throw new Error('ticket not found in redirect URL')
  return ticket
}

const TRUSTED_ORIGIN = process.env.CORS_ORIGIN?.split(',')[0]?.trim() ?? 'http://localhost:3002'
const FOREIGN_ORIGIN = 'https://evil.example'

// Browser-binding nonce a real `authorize` step would set as the oauth_state
// cookie. `seedState` stores its hash; callbacks send the matching cookie.
const OAUTH_NONCE = 'e2e-oauth-state-nonce'
const OAUTH_STATE_COOKIE = `oauth_state=${OAUTH_NONCE}`

describe('OAuth (e2e)', () => {
  let app: INestApplication
  let prisma: PrismaService
  let context: E2ETestContext | undefined
  let stateService: OAuthStateService
  let providerFactory: OAuthProviderFactory

  beforeAll(async () => {
    context = await setupWithOpenSignup()
    app = context.app
    prisma = context.prisma
    stateService = app.get(OAuthStateService)
    providerFactory = app.get(OAuthProviderFactory)
  }, 120000)

  afterAll(async () => {
    if (context) {
      await teardownE2ETest(context)
    }
  }, 120000)

  beforeEach(async () => {
    await cleanDatabase(prisma, context!.cache, context!.throttlerStorage)
    // Inject mock provider under 'google' name
    ;(providerFactory as unknown as { providers: Map<string, OAuthProvider> }).providers.set(
      'google',
      createMockProvider()
    )
  })

  // Store OAuth state already bound to OAUTH_NONCE (simulates a real authorize
  // step). Callbacks must send `OAUTH_STATE_COOKIE` to pass the browser binding.
  async function seedState(state: string, data: Omit<OAuthStateData, 'browserNonceHash'>) {
    await stateService.store(state, { ...data, browserNonceHash: hashOAuthStateNonce(OAUTH_NONCE) })
  }

  describe('GET /auth/oauth/providers', () => {
    it('should return list of configured providers', async () => {
      const res = await request(app.getHttpServer()).get('/auth/oauth/providers').expect(200)

      expect(res.body.providers).toContain('google')
    })
  })

  describe('GET /auth/oauth/:provider', () => {
    it('should redirect to provider authorization URL', async () => {
      const res = await request(app.getHttpServer()).get('/auth/oauth/google').expect(302)

      expect(res.headers.location).toContain('mock-oauth.example.com/authorize')
      expect(res.headers.location).toContain('state=')
    })

    it('should return 400 for unconfigured provider', async () => {
      await request(app.getHttpServer()).get('/auth/oauth/nonexistent').expect(400)
    })
  })

  describe('GET /auth/oauth/:provider/callback', () => {
    it('should return 400 when code is missing', async () => {
      await request(app.getHttpServer())
        .get('/auth/oauth/google/callback?state=some-state')
        .expect(400)
    })

    it('should return 400 when state is missing', async () => {
      await request(app.getHttpServer())
        .get('/auth/oauth/google/callback?code=some-code')
        .expect(400)
    })

    it('should return 400 when state is invalid', async () => {
      await request(app.getHttpServer())
        .get('/auth/oauth/google/callback?code=some-code&state=invalid-state')
        .expect(400)
    })

    it('should reject callback when the browser binding cookie is missing', async () => {
      // Simulates an attacker-initiated state opened in a victim browser that
      // never received the oauth_state cookie — login CSRF / session swap.
      const state = 'valid-state-no-binding'
      await seedState(state, { provider: 'google', codeVerifier: 'test-verifier', mode: 'login' })

      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .expect(400)

      // No session/user created when binding fails.
      expect(await prisma.user.count()).toBe(0)
      expect(await prisma.session.count()).toBe(0)
    })

    it('should reject callback when the browser binding cookie mismatches', async () => {
      const state = 'valid-state-wrong-binding'
      await seedState(state, { provider: 'google', codeVerifier: 'test-verifier', mode: 'login' })

      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', 'oauth_state=a-different-browser-nonce')
        .expect(400)

      expect(await prisma.user.count()).toBe(0)
    })

    it('should create new user and redirect on valid callback', async () => {
      const state = 'valid-state-new-user'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'test-verifier',
        mode: 'login',
      })

      const res = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      // Should redirect to frontend with a one-time login ticket, never an access token.
      const location = new URL(res.headers.location!)
      expect(location.pathname).toBe(`${localePathPrefix(DEFAULT_LOCALE)}/auth/callback`)
      expect(location.searchParams.get('ticket')).toBeTruthy()
      expect(location.searchParams.has('token')).toBe(false)

      // User should be created in database
      const user = await prisma.user.findUnique({
        where: { emailCanonical: 'oauth-user@example.com' },
        include: { accounts: true },
      })
      expect(user).toBeDefined()
      expect(user!.emailVerified).toBe(true)
      expect(user!.name).toBe('OAuth User')
      expect(user!.accounts).toHaveLength(1)
      expect(user!.accounts[0]!.provider).toBe('GOOGLE')
      expect(user!.accounts[0]!.providerAccountId).toBe('oauth-uid-123')
    })

    // D2: a new OAuth user's locale is seeded from the Accept-Language sent at
    // the authorize step, carried through the one-time state into account
    // creation. Drives the real authorize → cookie → callback path.
    it('seeds a new OAuth user locale from the authorize-time Accept-Language', async () => {
      const locale = SERVED_LOCALES.find((value) => value !== DEFAULT_LOCALE) ?? DEFAULT_LOCALE
      const authorizeRes = await request(app.getHttpServer())
        .get('/auth/oauth/google')
        .set('Accept-Language', locale)
        .expect(302)

      const state = new URL(authorizeRes.headers.location!).searchParams.get('state')!
      const setCookies = authorizeRes.headers['set-cookie'] as unknown as string[]
      const bindingCookie = setCookies.find((c) => c.startsWith('oauth_state='))!.split(';')[0]!

      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', bindingCookie)
        .expect(302)

      const user = await prisma.user.findUnique({
        where: { emailCanonical: 'oauth-user@example.com' },
      })
      expect(user?.locale).toBe(locale)
    })

    // The login redirect must carry the locale the account actually ends up
    // with — not merely *some* locale. An `/(en|ru)/` assertion would pass
    // against a hardcoded default path, so request the other served locale when available.
    it('redirects to the callback under the locale the new user was seeded with', async () => {
      const locale = SERVED_LOCALES.find((value) => value !== DEFAULT_LOCALE) ?? DEFAULT_LOCALE
      const authorizeRes = await request(app.getHttpServer())
        .get('/auth/oauth/google')
        .set('Accept-Language', locale)
        .expect(302)

      const state = new URL(authorizeRes.headers.location!).searchParams.get('state')!
      const setCookies = authorizeRes.headers['set-cookie'] as unknown as string[]
      const bindingCookie = setCookies.find((c) => c.startsWith('oauth_state='))!.split(';')[0]!

      const res = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', bindingCookie)
        .expect(302)

      const user = await prisma.user.findUnique({
        where: { emailCanonical: 'oauth-user@example.com' },
      })
      expect(user?.locale).toBe(locale)
      expect(new URL(res.headers.location!).pathname).toBe(
        `${localePathPrefix(locale)}/auth/callback`
      )
      expect(new URL(res.headers.location!).searchParams.has('ticket')).toBe(true)
    })

    it('falls back to the DB default locale when authorize has no usable Accept-Language', async () => {
      const authorizeRes = await request(app.getHttpServer())
        .get('/auth/oauth/google')
        .set('Accept-Language', 'de-DE,de;q=0.9')
        .expect(302)

      const state = new URL(authorizeRes.headers.location!).searchParams.get('state')!
      const setCookies = authorizeRes.headers['set-cookie'] as unknown as string[]
      const bindingCookie = setCookies.find((c) => c.startsWith('oauth_state='))!.split(';')[0]!

      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', bindingCookie)
        .expect(302)

      const user = await prisma.user.findUnique({
        where: { emailCanonical: 'oauth-user@example.com' },
      })
      expect(user?.locale).toBe(DEFAULT_LOCALE)
    })

    it('should set refresh_token cookie on successful callback', async () => {
      const state = 'valid-state-cookie'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'test-verifier',
        mode: 'login',
      })

      const res = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const cookies = res.headers['set-cookie'] as unknown as string[]
      const refreshCookie = cookies.find((c) => c.startsWith('refresh_token='))
      expect(refreshCookie).toBeDefined()
      expect(refreshCookie).toContain('HttpOnly')
      expect(refreshCookie).toContain('Path=/')
    })

    it('exchanges a ticket and lets an OAuth-only account set its first password by email', async () => {
      const state = 'valid-state-exchange'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'test-verifier',
        mode: 'login',
      })

      const callbackRes = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      expect(await prisma.session.count()).toBe(0)
      expect(await prisma.authSessionFamily.count()).toBe(0)
      const ticket = extractTicket(callbackRes.headers.location)
      const refreshCookie = extractRefreshCookie(callbackRes.headers['set-cookie'])

      const exchangeRes = await request(app.getHttpServer())
        .post('/auth/oauth/exchange')
        .set('Cookie', refreshCookie)
        .send({ ticket })
        .expect(200)

      expect(exchangeRes.body.accessToken).toEqual(expect.any(String))
      expect(exchangeRes.body.accessToken.split('.')).toHaveLength(3)
      expect(await prisma.authSessionFamily.count()).toBe(1)
      const authorization = `Bearer ${exchangeRes.body.accessToken}`
      const profile = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', authorization)
        .expect(200)
      expect(profile.body.user.hasPassword).toBe(false)
      const email = 'oauth-user@example.com'
      const password = 'FixtureFirstPassword123'
      const deliver = jest
        .spyOn(app.get(EmailService), 'sendPasswordResetEmail')
        .mockResolvedValue(undefined)
      try {
        await request(app.getHttpServer())
          .post('/auth/forgot-password')
          .set('Authorization', authorization)
          .send({ email })
          .expect(200)
        expect(deliver).toHaveBeenCalledTimes(1)
        const token = new URL(deliver.mock.calls[0]![1].resetUrl).searchParams.get('token')
        expect(token).toEqual(expect.any(String))
        await request(app.getHttpServer())
          .post('/auth/reset-password')
          .send({ token, password })
          .expect(204)
        await request(app.getHttpServer())
          .post('/auth/reset-password')
          .send({ token, password })
          .expect(401)
      } finally {
        deliver.mockRestore()
      }
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Cookie', refreshCookie)
        .expect(401)
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200)
      const updated = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${login.body.accessToken}`)
        .expect(200)
      expect(updated.body.user.hasPassword).toBe(true)
    })

    it('should reject replay of the same ticket', async () => {
      const state = 'valid-state-ticket-replay'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'test-verifier',
        mode: 'login',
      })

      const callbackRes = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const ticket = extractTicket(callbackRes.headers.location)
      const refreshCookie = extractRefreshCookie(callbackRes.headers['set-cookie'])

      await request(app.getHttpServer())
        .post('/auth/oauth/exchange')
        .set('Cookie', refreshCookie)
        .send({ ticket })
        .expect(200)

      await request(app.getHttpServer())
        .post('/auth/oauth/exchange')
        .set('Cookie', refreshCookie)
        .send({ ticket })
        .expect(401)
    })

    it('should reject exchange without refresh cookie', async () => {
      const state = 'valid-state-no-cookie'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'test-verifier',
        mode: 'login',
      })

      const callbackRes = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const ticket = extractTicket(callbackRes.headers.location)

      await request(app.getHttpServer()).post('/auth/oauth/exchange').send({ ticket }).expect(401)
    })

    it('should reject invalid ticket', async () => {
      const state = 'valid-state-invalid-ticket'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'test-verifier',
        mode: 'login',
      })

      const callbackRes = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const refreshCookie = extractRefreshCookie(callbackRes.headers['set-cookie'])

      await request(app.getHttpServer())
        .post('/auth/oauth/exchange')
        .set('Cookie', refreshCookie)
        .send({ ticket: 'invalid-ticket' })
        .expect(401)
    })

    it('should reject exchange from a foreign Origin', async () => {
      const state = 'valid-state-foreign-origin'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'test-verifier',
        mode: 'login',
      })

      const callbackRes = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const ticket = extractTicket(callbackRes.headers.location)
      const refreshCookie = extractRefreshCookie(callbackRes.headers['set-cookie'])

      const response = await request(app.getHttpServer())
        .post('/auth/oauth/exchange')
        .set('Origin', FOREIGN_ORIGIN)
        .set('Cookie', refreshCookie)
        .send({ ticket })
        .expect(403)

      expect(response.body.errorCode).toBe(AuthErrorCode.AUTH_ORIGIN_REJECTED)
    })

    it('should allow exchange from a trusted Origin', async () => {
      const state = 'valid-state-trusted-origin'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'test-verifier',
        mode: 'login',
      })

      const callbackRes = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const ticket = extractTicket(callbackRes.headers.location)
      const refreshCookie = extractRefreshCookie(callbackRes.headers['set-cookie'])

      await request(app.getHttpServer())
        .post('/auth/oauth/exchange')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', refreshCookie)
        .send({ ticket })
        .expect(200)
    })

    it('should reject missing or already consumed ticket', async () => {
      const state = 'valid-state-consumed-ticket'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'test-verifier',
        mode: 'login',
      })

      const callbackRes = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const ticket = extractTicket(callbackRes.headers.location)
      const refreshCookie = extractRefreshCookie(callbackRes.headers['set-cookie'])

      await request(app.getHttpServer())
        .post('/auth/oauth/exchange')
        .set('Cookie', refreshCookie)
        .send({ ticket })
        .expect(200)

      await request(app.getHttpServer())
        .post('/auth/oauth/exchange')
        .set('Cookie', refreshCookie)
        .send({ ticket })
        .expect(401)
    })

    it('should login existing OAuth user without creating duplicate', async () => {
      // First login — creates user
      const state1 = 'valid-state-first'
      await seedState(state1, {
        provider: 'google',
        codeVerifier: 'verifier-1',
        mode: 'login',
      })
      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state1}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      // Second login — same OAuth account
      const state2 = 'valid-state-second'
      await seedState(state2, {
        provider: 'google',
        codeVerifier: 'verifier-2',
        mode: 'login',
      })
      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state2}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      // Should still have only one user and one OAuth account
      const users = await prisma.user.findMany()
      expect(users).toHaveLength(1)

      const accounts = await prisma.oAuthAccount.findMany()
      expect(accounts).toHaveLength(1)
    })

    it('should link OAuth account to existing user with same email', async () => {
      // Register user with password first
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'oauth-user@example.com', password: 'StrongP@ss123' })
        .expect(201)

      // OAuth login with same email — should link, not create new user
      const state = 'valid-state-link'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'verifier',
        mode: 'login',
      })
      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const users = await prisma.user.findMany()
      expect(users).toHaveLength(1)

      const accounts = await prisma.oAuthAccount.findMany()
      expect(accounts).toHaveLength(1)
      expect(accounts[0]!.userId).toBe(users[0]!.id)
    })

    it('should verify email when OAuth provider confirms it', async () => {
      // Register user (emailVerified = false)
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'oauth-user@example.com', password: 'StrongP@ss123' })
        .expect(201)

      const userBefore = await prisma.user.findUnique({
        where: { emailCanonical: 'oauth-user@example.com' },
      })
      expect(userBefore!.emailVerified).toBe(false)

      // OAuth login with emailVerified: true — should update user
      const state = 'valid-state-verify'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'verifier',
        mode: 'login',
      })
      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const userAfter = await prisma.user.findUnique({
        where: { emailCanonical: 'oauth-user@example.com' },
      })
      expect(userAfter!.emailVerified).toBe(true)
    })

    it('should link existing user when provider email casing differs', async () => {
      ;(providerFactory as unknown as { providers: Map<string, OAuthProvider> }).providers.set(
        'google',
        createMockProvider({ email: 'OAuth-User@Example.COM' })
      )

      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'oauth-user@example.com', password: 'StrongP@ss123' })
        .expect(201)

      const state = 'valid-state-mixed-case-email'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'verifier',
        mode: 'login',
      })

      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const users = await prisma.user.findMany({
        where: { emailCanonical: 'oauth-user@example.com' },
      })
      expect(users).toHaveLength(1)
      expect(await prisma.oAuthAccount.count()).toBe(1)
    })

    it('should return 400 when provider returns no email', async () => {
      ;(providerFactory as unknown as { providers: Map<string, OAuthProvider> }).providers.set(
        'google',
        createMockProvider({ email: null })
      )

      const state = 'valid-state-no-email'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'verifier',
        mode: 'login',
      })

      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(400)
    })

    it('should return 400 when state provider does not match URL', async () => {
      // Store state for 'github' but call callback for 'google'
      const state = 'valid-state-mismatch'
      await seedState(state, {
        provider: 'github',
        codeVerifier: 'verifier',
        mode: 'login',
      })

      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(400)
    })

    it('should prevent state replay (one-time use)', async () => {
      const state = 'valid-state-replay'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'verifier',
        mode: 'login',
      })

      // First use — success
      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      // Second use — state already consumed
      await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(400)
    })

    it('should keep link flow redirect unchanged', async () => {
      const accountLocale =
        SERVED_LOCALES.find((locale) => locale !== DEFAULT_LOCALE) ?? DEFAULT_LOCALE
      const user = await prisma.user.create({
        data: {
          email: 'link-flow@example.com',
          emailCanonical: 'link-flow@example.com',
          emailVerified: true,
          name: 'Link Flow User',
          locale: accountLocale,
        },
      })

      const state = 'valid-state-link-flow'
      await seedState(state, {
        provider: 'google',
        codeVerifier: 'verifier',
        mode: 'link',
        userId: user.id,
      })

      const res = await request(app.getHttpServer())
        .get(`/auth/oauth/google/callback?code=auth-code&state=${state}`)
        .set('Cookie', OAUTH_STATE_COOKIE)
        .expect(302)

      const location = new URL(res.headers.location!)
      expect(location.pathname).toBe(`${localePathPrefix(accountLocale)}/settings/linked-accounts`)
      expect(location.searchParams.get('linked')).toBe('google')
      expect(location.searchParams.has('ticket')).toBe(false)
      expect(location.searchParams.has('token')).toBe(false)
    })
  })

  describe('POST /auth/oauth/apple/callback (form_post)', () => {
    // Apple uses response_mode=form_post: a cross-site POST that does NOT carry
    // the SameSite=Lax `oauth_state` cookie. Its binding rides a separate
    // SameSite=None `oauth_state_apple` cookie.
    const APPLE_STATE_COOKIE = `oauth_state_apple=${OAUTH_NONCE}`
    const APPLE_USER_FIELD = JSON.stringify({
      name: { firstName: 'Jane', lastName: 'Appleseed' },
      email: 'apple-user@example.com',
    })

    // Real Apple carries no name in userinfo (displayName: null) — the name
    // arrives only in the first-login `user` form field.
    function registerAppleProvider() {
      const provider: OAuthProvider = {
        name: 'apple',
        getAuthorizationURL: async (state: string): Promise<URL> =>
          new URL(`https://appleid.apple.com/auth/authorize?state=${state}`),
        exchangeCode: async (): Promise<OAuthTokens> => ({ accessToken: 'apple-access-token' }),
        getUserProfile: async (): Promise<OAuthUserProfile> => ({
          providerId: 'apple-uid-789',
          provider: 'apple',
          email: 'apple-user@example.com',
          emailVerified: true,
          displayName: null,
          avatarSourceUrl: null,
        }),
      }
      ;(providerFactory as unknown as { providers: Map<string, OAuthProvider> }).providers.set(
        'apple',
        provider
      )
    }

    beforeEach(() => {
      registerAppleProvider()
    })

    it('should create the user with the first-login name and redirect with a ticket', async () => {
      const state = 'apple-state-new-user'
      await seedState(state, { provider: 'apple', codeVerifier: 'test-verifier', mode: 'login' })

      const res = await request(app.getHttpServer())
        .post('/auth/oauth/apple/callback')
        .set('Cookie', APPLE_STATE_COOKIE)
        .type('form')
        .send({ code: 'auth-code', state, user: APPLE_USER_FIELD })
        .expect(302)

      const location = new URL(res.headers.location!)
      expect(location.pathname).toBe(`${localePathPrefix(DEFAULT_LOCALE)}/auth/callback`)
      expect(location.searchParams.get('ticket')).toBeTruthy()
      expect(location.searchParams.has('token')).toBe(false)

      const user = await prisma.user.findUnique({
        where: { emailCanonical: 'apple-user@example.com' },
        include: { accounts: true },
      })
      expect(user).not.toBeNull()
      expect(user!.name).toBe('Jane Appleseed')
      expect(user!.accounts[0]!.provider).toBe('APPLE')
      expect(user!.accounts[0]!.providerAccountId).toBe('apple-uid-789')
    })

    it('should create the user with a null name when no `user` field is sent', async () => {
      const state = 'apple-state-no-name'
      await seedState(state, { provider: 'apple', codeVerifier: 'test-verifier', mode: 'login' })

      await request(app.getHttpServer())
        .post('/auth/oauth/apple/callback')
        .set('Cookie', APPLE_STATE_COOKIE)
        .type('form')
        .send({ code: 'auth-code', state })
        .expect(302)

      const user = await prisma.user.findUnique({
        where: { emailCanonical: 'apple-user@example.com' },
      })
      expect(user).not.toBeNull()
      expect(user!.name).toBeNull()
    })

    it('should reject the form_post callback when the Apple binding cookie is missing', async () => {
      const state = 'apple-state-no-binding'
      await seedState(state, { provider: 'apple', codeVerifier: 'test-verifier', mode: 'login' })

      await request(app.getHttpServer())
        .post('/auth/oauth/apple/callback')
        .type('form')
        .send({ code: 'auth-code', state, user: APPLE_USER_FIELD })
        .expect(400)

      expect(await prisma.user.count()).toBe(0)
    })

    it('should reject the form_post callback when the Apple binding cookie mismatches', async () => {
      const state = 'apple-state-bad-binding'
      await seedState(state, { provider: 'apple', codeVerifier: 'test-verifier', mode: 'login' })

      await request(app.getHttpServer())
        .post('/auth/oauth/apple/callback')
        .set('Cookie', 'oauth_state_apple=a-different-browser-nonce')
        .type('form')
        .send({ code: 'auth-code', state, user: APPLE_USER_FIELD })
        .expect(400)

      expect(await prisma.user.count()).toBe(0)
    })

    it('should reject a replayed state (single-use)', async () => {
      const state = 'apple-state-replay'
      await seedState(state, { provider: 'apple', codeVerifier: 'test-verifier', mode: 'login' })

      await request(app.getHttpServer())
        .post('/auth/oauth/apple/callback')
        .set('Cookie', APPLE_STATE_COOKIE)
        .type('form')
        .send({ code: 'auth-code', state, user: APPLE_USER_FIELD })
        .expect(302)

      // Same state again: state is consumed atomically (GETDEL) on first use.
      await request(app.getHttpServer())
        .post('/auth/oauth/apple/callback')
        .set('Cookie', APPLE_STATE_COOKIE)
        .type('form')
        .send({ code: 'auth-code', state, user: APPLE_USER_FIELD })
        .expect(400)

      expect(await prisma.user.count()).toBe(1)
    })

    it('should set only the SameSite=None; Secure Apple binding cookie on authorize', async () => {
      const res = await request(app.getHttpServer()).get('/auth/oauth/apple').expect(302)

      const cookies = res.headers['set-cookie'] as unknown as string[]
      const appleCookie = cookies.find((c) => c.startsWith('oauth_state_apple='))
      expect(appleCookie).toBeDefined()
      expect(appleCookie).toContain('HttpOnly')
      expect(appleCookie).toContain('Secure')
      expect(appleCookie).toContain('SameSite=None')
      expect(appleCookie).toContain('Path=/api/v1/auth/oauth/apple/callback')
      expect(appleCookie).toContain('Max-Age=300')
      // The Lax redirect cookie is never set for the form_post provider.
      expect(cookies.some((c) => c.startsWith('oauth_state='))).toBe(false)
    })

    it('should clear the Apple binding cookie (same name + path) on a successful callback', async () => {
      const state = 'apple-state-clear-cookie'
      await seedState(state, { provider: 'apple', codeVerifier: 'test-verifier', mode: 'login' })

      const res = await request(app.getHttpServer())
        .post('/auth/oauth/apple/callback')
        .set('Cookie', APPLE_STATE_COOKIE)
        .type('form')
        .send({ code: 'auth-code', state, user: APPLE_USER_FIELD })
        .expect(302)

      const cookies = res.headers['set-cookie'] as unknown as string[]
      const cleared = cookies.find((c) => c.startsWith('oauth_state_apple='))
      expect(cleared).toBeDefined()
      expect(cleared).toContain('Path=/api/v1/auth/oauth/apple/callback')
      // Expiry cookie: empty value and/or a past/zero Max-Age/Expires.
      expect(cleared).toMatch(/oauth_state_apple=;|Expires=Thu, 01 Jan 1970|Max-Age=0/)
    })

    it('should link Apple via form_post without creating a session or overwriting the name', async () => {
      const accountLocale =
        SERVED_LOCALES.find((locale) => locale !== DEFAULT_LOCALE) ?? DEFAULT_LOCALE
      const user = await prisma.user.create({
        data: {
          email: 'apple-link@example.com',
          emailCanonical: 'apple-link@example.com',
          emailVerified: true,
          name: 'Existing Name',
          locale: accountLocale,
        },
      })

      const state = 'apple-state-link'
      await seedState(state, {
        provider: 'apple',
        codeVerifier: 'test-verifier',
        mode: 'link',
        userId: user.id,
      })

      const res = await request(app.getHttpServer())
        .post('/auth/oauth/apple/callback')
        .set('Cookie', APPLE_STATE_COOKIE)
        .type('form')
        // A spoofed first-login name must NOT overwrite the existing user's name.
        .send({ code: 'auth-code', state, user: APPLE_USER_FIELD })
        .expect(302)

      const location = new URL(res.headers.location!)
      expect(location.pathname).toBe(`${localePathPrefix(accountLocale)}/settings/linked-accounts`)
      expect(location.searchParams.get('linked')).toBe('apple')
      expect(location.searchParams.has('ticket')).toBe(false)

      const linked = await prisma.user.findUnique({
        where: { id: user.id },
        include: { accounts: true },
      })
      expect(linked!.name).toBe('Existing Name')
      expect(linked!.accounts[0]!.provider).toBe('APPLE')
      expect(await prisma.session.count()).toBe(0)
    })

    it('should 404 a POST callback for a redirect provider (transport is Apple-only)', async () => {
      const state = 'google-post-rejected'
      await seedState(state, { provider: 'google', codeVerifier: 'test-verifier', mode: 'login' })

      await request(app.getHttpServer())
        .post('/auth/oauth/google/callback')
        .set('Cookie', APPLE_STATE_COOKIE)
        .type('form')
        .send({ code: 'auth-code', state, user: APPLE_USER_FIELD })
        .expect(404)

      // Fails closed before any state/provider-code consumption — no user created.
      expect(await prisma.user.count()).toBe(0)
    })

    it('should 404 a GET callback for Apple (Apple never returns via GET)', async () => {
      const state = 'apple-get-rejected'
      await seedState(state, { provider: 'apple', codeVerifier: 'test-verifier', mode: 'login' })

      await request(app.getHttpServer())
        .get(`/auth/oauth/apple/callback?code=auth-code&state=${state}`)
        .set('Cookie', APPLE_STATE_COOKIE)
        .expect(404)

      expect(await prisma.user.count()).toBe(0)
    })
  })
})
