import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { scheduler } from 'node:timers/promises'

import { jest } from '@jest/globals'
import { hash } from 'argon2'
import { generate } from 'otplib'
import request from 'supertest'

import {
  BROWSER_AUTH_HEADERS,
  DEFAULT_LOCALE,
  frontendPlacementPayload,
  PRODUCT_ADMIN_CONFIG,
  WEB_FRONTEND_HEADERS,
} from '@amcore/shared'

import { MfaEncryptionService } from '../src/core/auth/mfa/mfa-encryption.service.js'
import { backupCodeHash, generateBackupCodes } from '../src/core/auth/mfa/mfa-secrets.js'
import { createTotpSecret } from '../src/core/auth/mfa/mfa-totp.js'
import { mfaDatabaseClock } from '../src/core/auth/mfa/mfa-transaction.js'
import { prunePasskeyIntents } from '../src/core/auth/passkeys/passkey-retention.js'
import type { SendEmailParams } from '../src/infrastructure/email/email.types.js'
import { acquireXactLock } from '../src/prisma/advisory-lock.js'

import { virtualPasskey } from './fixtures/passkey-authenticator.js'
import { type E2ETestContext, setupE2ETest, teardownE2ETest } from './helpers.js'
import { selectOpenSignup } from './open-signup.fixture.js'

const origin = 'https://app.example.test'
const staff = PRODUCT_ADMIN_CONFIG.mode === 'host' ? 'https://staff.example.test' : origin
const key = randomBytes(32).toString('hex')
const fingerprint = createHash('sha256')
  .update(frontendPlacementPayload(origin, staff))
  .digest('hex')
const headers = {
  origin,
  [WEB_FRONTEND_HEADERS.frontend]: 'site',
  [WEB_FRONTEND_HEADERS.placement]: fingerprint,
  [WEB_FRONTEND_HEADERS.key]: key,
  [BROWSER_AUTH_HEADERS.audience]: 'product',
  [BROWSER_AUTH_HEADERS.key]: key,
}
const environment = {
  FRONTEND_URL: origin,
  PRODUCT_ADMIN_ORIGIN: staff,
  WEB_FRONTEND_CONTEXT_KEY: key,
  PASSKEYS_CONFIGURED: 'true',
  STEP_UP_MAX_AGE_SECONDS: '120',
  MFA_ACTIVE_KEY_ID: 'passkey-fixture',
  MFA_ENCRYPTION_KEYS: JSON.stringify({
    'passkey-fixture': Buffer.alloc(32, 7).toString('base64'),
  }),
  AUTH_PUBLIC_SIGNUP_ENABLED: 'true',
}

const rpId = new URL(origin).hostname
const privateValue = () => randomBytes(32).toString('base64url')

function tokenFromMessage(messages: Map<string, string>, email: string, page: string): string {
  const match = messages.get(email)?.match(/href="([^"]+)"/g)
  const href = match
    ?.map((link) => link.slice(6, -1))
    .find((link) => link.includes('/' + page + '?'))
  const url = href ? new URL(href.replaceAll('&amp;', '&')) : null
  const token = url?.searchParams.get('token')
  if (!token || url?.origin !== origin) throw new Error('Expected the rendered account email link')
  return token
}

describe('Passkey mail intent through public auth transport', () => {
  let context: E2ETestContext
  const messages = new Map<string, string>()
  let saved: NodeJS.ProcessEnv

  beforeAll(async () => {
    saved = process.env
    process.env = { ...saved, ...environment }
    selectOpenSignup()
    context = await setupE2ETest((builder) =>
      builder.overrideProvider('EmailProvider').useValue({
        send: jest.fn(async ({ to, html }: SendEmailParams) => {
          messages.set(to, html)
          return { id: 'isolated-passkey-mail', success: true }
        }),
      })
    )
  }, 120000)

  afterAll(async () => {
    try {
      if (context) await teardownE2ETest(context)
    } finally {
      process.env = saved
    }
  }, 120000)

  const post = (route: string) => request(context.app.getHttpServer()).post('/auth/' + route)

  async function browserEntry() {
    const { body } = await post('browser-publications/bootstrap').set(headers).send({}).expect(200)
    return {
      ...headers,
      [BROWSER_AUTH_HEADERS.binding]: String(body.binding),
      [BROWSER_AUTH_HEADERS.contextId]: String(body.view.contextId),
      [BROWSER_AUTH_HEADERS.generation]: String(body.view.generation),
    }
  }

  async function enrollFixture(userId: string, email: string) {
    const db = context.prisma
    // Isolated active account verifies the MFA flow, not deployment activation.
    await db.mfaProtocol.upsert({
      where: { id: 'platform' },
      create: { id: 'platform', state: 'active', version: 1 },
      update: { state: 'active', version: 1 },
    })
    await db.user.update({
      where: { id: userId },
      data: {
        systemRole: 'SUPER_ADMIN',
        passwordHash: await hash('<fake-protected-fixture-Password123>'),
      },
    })
    await db.mfaAccount.update({
      where: { userId },
      data: { required: true, setupComplete: true, securityVersion: 1, codeGeneration: 1 },
    })
    const factorId = randomUUID()
    const { secret } = createTotpSecret(email)
    const encrypted = context.app.get(MfaEncryptionService).encrypt(userId, factorId, secret)
    await db.mfaFactor.create({ data: { id: factorId, userId, ...encrypted } })
    const code = generateBackupCodes()[0]!
    await db.mfaRecoveryCode.create({
      data: { userId, generation: 1, hash: backupCodeHash(userId, 1, code) },
    })
    return { secret, code }
  }

  async function finishProtectedPasskey(
    userId: string,
    authenticator: ReturnType<typeof virtualPasskey>,
    handle: string,
    counter: number,
    secondProof: () => Promise<{ method: 'totp' | 'recovery_code'; code: string }>
  ) {
    const entry = await browserEntry()
    const { body: options } = await post('passkeys/login/options').set(entry).send({}).expect(200)
    const { body: started } = await post('passkeys/login/verify')
      .set(entry)
      .send({
        attemptId: options.attemptId,
        response: authenticator.assertion(options.options.challenge, handle, 5, counter),
      })
      .expect(202)
    expect(started).toMatchObject({ nextAction: 'verify' })
    expect(started).not.toHaveProperty('accessToken')
    entry[BROWSER_AUTH_HEADERS.generation] = String(started.browser.generation)
    const continuation = { ...entry, 'x-mfa-continuation': String(started.continuation) }
    const proof = await secondProof()
    await post('mfa/verify')
      .set(continuation)
      .send({
        purpose: 'login',
        operationId: randomUUID(),
        proof,
      })
      .expect(200)
    const operationId = randomUUID()
    const vaultBinding = privateValue()
    const { body: issued } = await post('mfa/complete')
      .set(continuation)
      .send({
        purpose: 'login',
        operationId,
        vaultBinding,
      })
      .expect(200)
    await post('mfa/publication/acknowledge')
      .set(continuation)
      .send({
        purpose: 'login',
        operationId,
        vaultBinding,
        receipt: issued.publication.receipt,
        accessToken: issued.accessToken,
      })
      .expect(200)
    const binding = await context.prisma.browserAuthContext.findUniqueOrThrow({
      where: { id: entry[BROWSER_AUTH_HEADERS.contextId] },
    })
    expect(binding.state).toBe('published')
    const family = await context.prisma.authSessionFamily.findFirstOrThrow({
      where: { id: binding.currentFamilyId!, userId },
    })
    expect(family).toMatchObject({
      userId,
      publicationState: 'published',
      primaryMethod: 'passkey',
      mfaMethod: proof.method,
    })
    return {
      familyId: family.id,
      session: { ...entry, authorization: `Bearer ${issued.accessToken}` },
    }
  }

  it('waits for the first policy write before admitting public password registration', async () => {
    const email = 'passkey-policy-race@example.test'
    const db = context.prisma
    let registration: PromiseLike<request.Response> | undefined
    await db.$transaction(async (tx) => {
      await acquireXactLock(tx, 'passkey-policy')
      expect(await tx.passkeyPolicy.count()).toBe(0)
      const [writer] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`
      if (!writer) throw new Error('Expected the policy writer PID')
      registration = post('register')
        .send({ email, password: 'FixtureOnlyPassword123!', name: 'Policy race' })
        .then((response) => response)
      const deadline = Date.now() + 2500
      let blocked = false
      while (!blocked && Date.now() < deadline) {
        const [row] = await db.$queryRaw<{ waiting: boolean }[]>`
          SELECT EXISTS(SELECT 1 FROM pg_stat_activity
            WHERE ${writer.pid} = ANY(pg_blocking_pids(pid))
              AND query LIKE '%pg_advisory_xact_lock_shared%') AS waiting`
        blocked = row?.waiting === true
        if (!blocked) await scheduler.wait(10)
      }
      expect(blocked).toBe(true)
      await tx.passkeyPolicy.create({
        data: {
          id: 'platform',
          enabled: true,
          generation: 1,
          registrationMode: 'passkey',
          sites: { site: { origin, rpId } },
        },
      })
    })
    try {
      expect((await registration)?.status).toBe(403)
      expect(await db.user.count({ where: { emailCanonical: email } })).toBe(0)
    } finally {
      await db.passkeyPolicy.delete({ where: { id: 'platform' } })
    }
  })

  it('reports an expired mail backlog and prunes it in a second bounded pass', async () => {
    const db = context.prisma
    const email = 'passkey-retention@example.test'
    await db.passkeyMailIntent.createMany({
      data: Array.from({ length: 201 }, () => ({
        tokenHash: randomBytes(32).toString('hex'),
        purpose: 'signup',
        email,
        emailCanonical: email,
        locale: DEFAULT_LOCALE,
        audience: 'site',
        origin,
        expiresAt: new Date(0),
      })),
    })
    expect(await prunePasskeyIntents(db)).toMatchObject({ mail: 200, hasMore: true })
    expect(await prunePasskeyIntents(db)).toMatchObject({ mail: 1, hasMore: false })
  })

  it('creates a scoped signup challenge only on the latest rendered signup link', async () => {
    const email = 'passkey-signup@example.test'
    const sites = { site: { origin, rpId: new URL(origin).hostname } }
    await context.prisma.passkeyPolicy.create({
      data: { id: 'platform', enabled: true, generation: 1, registrationMode: 'passkey', sites },
    })
    const registeredEmail = 'passkey-existing@example.test'
    await context.prisma.user.create({
      data: { email: registeredEmail, emailCanonical: registeredEmail },
    })
    for (const address of [email, registeredEmail]) {
      const { body } = await post('register')
        .send({ email: address, password: 'FixtureOnlyPassword123!', name: 'Policy test' })
        .expect(403)
      expect(body.errorCode).toBe('PUBLIC_SIGNUP_DISABLED')
    }
    await post('passkeys/mail/signup')
      .set(headers)
      .send({ email, name: 'Signup fixture', locale: DEFAULT_LOCALE })
      .expect(204)
    const token = tokenFromMessage(messages, email, 'passkey-registration')
    const entry = await browserEntry()
    const { body } = await post('passkeys/mail/options')
      .set(entry)
      .send({ token, purpose: 'signup' })
      .expect(200)
    expect(body.options.authenticatorSelection).toMatchObject({
      residentKey: 'required',
      userVerification: 'required',
    })
    expect(await context.prisma.user.findUnique({ where: { emailCanonical: email } })).toBe(null)
    await context.prisma.passkeyPolicy.update({
      where: { id: 'platform' },
      data: { generation: 2 },
    })
    await post('passkeys/mail/options').set(entry).send({ token, purpose: 'signup' }).expect(409)
    await post('passkeys/mail/signup')
      .set(headers)
      .send({ email, name: 'Signup fixture', locale: DEFAULT_LOCALE })
      .expect(204)
    const latest = tokenFromMessage(messages, email, 'passkey-registration')
    const { body: fresh } = await post('passkeys/mail/options')
      .set(entry)
      .send({ token: latest, purpose: 'signup' })
      .expect(200)
    const authenticator = virtualPasskey(origin)
    const signupContinuation = privateValue()
    const signupVault = privateValue()
    const signupOperation = randomUUID()
    const { body: signup } = await post('passkeys/mail/complete-signup')
      .set(entry)
      .set('x-mfa-continuation', signupContinuation)
      .set('x-mfa-vault-binding', signupVault)
      .set('x-amcore-login-attempt', signupOperation)
      .send({
        attemptId: fresh.attemptId,
        response: authenticator.registration(fresh.options.challenge),
      })
      .expect(201)
    const enrolled = await context.prisma.user.findUniqueOrThrow({ where: { id: signup.user.id } })
    expect(enrolled).toMatchObject({
      emailVerified: true,
      passkeyRegistration: true,
      passwordHash: null,
    })
    expect(await context.prisma.passkeyCredential.count({ where: { userId: enrolled.id } })).toBe(1)

    entry[BROWSER_AUTH_HEADERS.generation] = String(signup.publication.browser.generation)
    await post('mfa/publication/acknowledge')
      .set(entry)
      .set('x-mfa-continuation', signupContinuation)
      .send({
        purpose: 'login',
        operationId: signupOperation,
        vaultBinding: signupVault,
        accessToken: signup.accessToken,
        receipt: null,
      })
      .expect(200)
    await post('forgot-password').set(headers).send({ email }).expect(200)
    const whileSignedIn = tokenFromMessage(messages, email, 'passkey-recovery')
    await post('passkeys/mail/options')
      .set(entry)
      .send({ token: whileSignedIn, purpose: 'loss' })
      .expect(409)
    await post('passkeys/mail/recover-password')
      .set(entry)
      .send({ token: whileSignedIn, password: '<fake-recovery-passkey-password123>' })
      .expect(409)

    const login = await browserEntry()
    const { body: assertion } = await post('passkeys/login/options').set(login).send({}).expect(200)
    const payload = (flags: number) => ({
      attemptId: assertion.attemptId,
      response: authenticator.assertion(assertion.options.challenge, fresh.options.user.id, flags),
    })
    await post('passkeys/login/verify').set(login).send(payload(1)).expect(401)
    const { body: started } = await post('passkeys/login/verify')
      .set(login)
      .send(payload(5))
      .expect(202)
    expect(started).toMatchObject({ nextAction: 'complete' })
    await post('passkeys/login/verify').set(login).send(payload(5)).expect(409)

    const enrolledFactor = await enrollFixture(enrolled.id, email)
    const handle = fresh.options.user.id
    await finishProtectedPasskey(enrolled.id, authenticator, handle, 2, async () => ({
      method: 'recovery_code',
      code: enrolledFactor.code,
    }))
    const { familyId, session } = await finishProtectedPasskey(
      enrolled.id,
      authenticator,
      handle,
      3,
      async () => {
        const now = await mfaDatabaseClock(context.prisma)
        return {
          method: 'totp',
          code: await generate({
            secret: enrolledFactor.secret,
            epoch: Math.floor(now.getTime() / 1000),
          }),
        }
      }
    )
    expect(
      await context.prisma.mfaRecoveryCode.count({
        where: { userId: enrolled.id, consumedAt: { not: null } },
      })
    ).toBe(1)

    const now = await mfaDatabaseClock(context.prisma)
    await context.prisma.authSessionFamily.update({
      where: { id: familyId },
      data: { mfaAt: new Date(now.getTime() - 180_000) },
    })
    const target = await context.prisma.user.create({
      data: { email: 'role-target@example.test', emailCanonical: 'role-target@example.test' },
    })
    const command = () =>
      request(context.app.getHttpServer())
        .patch(`/admin/users/${target.id}`)
        .set(session)
        .send({ systemRole: 'SUPER_ADMIN' })
    const { body: denied } = await command().expect(403)
    expect(denied.details).toMatchObject({
      requiredProofs: ['second_factor'],
      proofWindowSeconds: 120,
    })
    const code = generateBackupCodes()[0]!
    await context.prisma.mfaRecoveryCode.create({
      data: { userId: enrolled.id, generation: 1, hash: backupCodeHash(enrolled.id, 1, code) },
    })
    const { body: needed } = await post('mfa/session-flow')
      .set(session)
      .send({
        purpose: 'reauthenticate',
        operationId: randomUUID(),
        proofWindowSeconds: 120,
      })
      .expect(200)
    expect(needed.requiredProofs).toEqual(['second_factor'])
    const proof = { ...session, 'x-mfa-continuation': String(needed.continuation) }
    const { authorization: expectedBearer, ...proofTransport } = proof
    expect(expectedBearer).toBe(session.authorization)
    await post('mfa/verify')
      .set(proofTransport)
      .send({
        purpose: 'reauthenticate',
        operationId: randomUUID(),
        proof: { method: 'recovery_code', code },
      })
      .expect(200)
    await post('mfa/reauthenticate')
      .set(proofTransport)
      .send({
        purpose: 'reauthenticate',
        operationId: randomUUID(),
      })
      .expect(200)
    await command().expect(200)
    expect(await context.prisma.user.findUniqueOrThrow({ where: { id: target.id } })).toMatchObject(
      { systemRole: 'SUPER_ADMIN' }
    )
    expect(
      await context.prisma.auditLog.count({
        where: {
          actorId: enrolled.id,
          targetId: target.id,
          action: 'admin.user.system_role_changed',
        },
      })
    ).toBe(1)

    await context.prisma.authSessionFamily.update({
      where: { id: familyId },
      data: { mfaAt: new Date(now.getTime() - 601_000) },
    })
    const { body: add } = await post('passkeys/settings/proof/options')
      .set(session)
      .send({ action: 'add', name: 'Another key' })
      .expect(200)
    await post('passkeys/settings/proof/verify')
      .set(session)
      .send({
        attemptId: add.attemptId,
        response: authenticator.assertion(add.options.challenge, handle, 5, 4),
      })
      .expect(200)
      .expect(({ body }) => {
        expect(body).toEqual({ kind: 'settings_confirmation', secondFactorMissing: true })
      })
    const addPassword = () =>
      post('passkeys/settings/add/options')
        .set(session)
        .send({ name: 'Another key', password: '<fake-protected-fixture-Password123>' })
    await addPassword().expect(403)
    expect(await context.prisma.passkeyCredential.count({ where: { userId: enrolled.id } })).toBe(1)
    const settingsCode = generateBackupCodes()[0]!
    await context.prisma.mfaRecoveryCode.create({
      data: {
        userId: enrolled.id,
        generation: 1,
        hash: backupCodeHash(enrolled.id, 1, settingsCode),
      },
    })
    const { body: settingsFlow } = await post('mfa/session-flow')
      .set(session)
      .send({ purpose: 'reauthenticate', operationId: randomUUID() })
      .expect(200)
    expect(settingsFlow.requiredProofs).toEqual(['second_factor'])
    const settingsProof = {
      ...proofTransport,
      'x-mfa-continuation': String(settingsFlow.continuation),
    }
    await post('mfa/verify')
      .set(settingsProof)
      .send({
        purpose: 'reauthenticate',
        operationId: randomUUID(),
        proof: { method: 'recovery_code', code: settingsCode },
      })
      .expect(200)
    await post('mfa/reauthenticate')
      .set(settingsProof)
      .send({ purpose: 'reauthenticate', operationId: randomUUID() })
      .expect(200)
    const { body: expired } = await addPassword().expect(200)
    await context.prisma.passkeyAttempt.update({
      where: { id: expired.attemptId },
      data: { expiresAt: new Date(0) },
    })
    const { body: refusal } = await post('passkeys/settings/add/verify')
      .set(session)
      .send({
        attemptId: expired.attemptId,
        response: virtualPasskey(origin).registration(expired.options.challenge),
      })
      .expect(409)
    expect(refusal.errorCode).toBe('PASSKEY_CONFIRMATION_EXPIRED')
    expect(await context.prisma.passkeyCredential.count({ where: { userId: enrolled.id } })).toBe(1)
    const { body: creation } = await addPassword().expect(200)
    const attestation = {
      attemptId: creation.attemptId,
      response: virtualPasskey(origin).registration(creation.options.challenge),
    }
    const { body: saved } = await post('passkeys/settings/add/verify')
      .set(session)
      .send(attestation)
      .expect(200)
    await post('passkeys/settings/add/verify').set(session).send(attestation).expect(409)
    const { body: revoke } = await post('passkeys/settings/proof/options')
      .set(session)
      .send({ action: 'revoke', id: saved.id, endSessions: false })
      .expect(200)
    await post('passkeys/settings/proof/verify')
      .set(session)
      .send({
        attemptId: revoke.attemptId,
        response: authenticator.assertion(revoke.options.challenge, handle, 5, 5),
      })
      .expect(200)
    const revoked = await context.prisma.passkeyCredential.findUniqueOrThrow({
      where: { id: saved.id },
    })
    expect(revoked.revokedAt).toBeInstanceOf(Date)
    expect(
      await context.prisma.authSessionFamily.findUnique({ where: { id: familyId } })
    ).toMatchObject({ revokedAt: null })

    await post('passkeys/login/options').set(session).send({}).expect(409)
    const remaining = virtualPasskey(origin)
    const { body: next } = await addPassword().expect(200)
    await post('passkeys/settings/add/verify')
      .set(session)
      .send({
        attemptId: next.attemptId,
        response: remaining.registration(next.options.challenge),
      })
      .expect(200)
    const original = await context.prisma.passkeyCredential.findFirstOrThrow({
      where: { userId: enrolled.id, credentialId: authenticator.id },
    })
    await post('passkeys/settings/revoke')
      .set(session)
      .send({
        id: original.id,
        endSessions: true,
        password: '<fake-protected-fixture-Password123>',
      })
      .expect(204)
    const anchor = session[BROWSER_AUTH_HEADERS.contextId]
    expect(
      await context.prisma.browserAuthContext.findUniqueOrThrow({ where: { id: anchor } })
    ).toMatchObject({ state: 'published', currentFamilyId: familyId })
    expect(
      await context.prisma.authSessionFamily.findUniqueOrThrow({ where: { id: familyId } })
    ).toMatchObject({ revokedAt: expect.any(Date) })

    const { body: again } = await post('passkeys/login/options').set(session).send({}).expect(200)
    const verifyAgain = (key: typeof remaining, counter: number) =>
      post('passkeys/login/verify')
        .set(session)
        .send({
          attemptId: again.attemptId,
          response: key.assertion(again.options.challenge, next.options.user.id, 5, counter),
        })
    await verifyAgain(authenticator, 6).expect(401)
    const { body: resumed } = await verifyAgain(remaining, 1).expect(202)
    expect(resumed).toMatchObject({ nextAction: 'verify' })
  })

  it('uses the rendered recovery link once and revokes older keys after disabling', async () => {
    const email = 'passkey-loss@example.test'
    const password = '<fake-passkey-recovery-password-Long123!>'
    await context.prisma.passkeyPolicy.update({
      where: { id: 'platform' },
      data: { enabled: false, generation: 3 },
    })
    const user = await context.prisma.user.create({
      data: { email, emailCanonical: email, emailVerified: true, passkeyRegistration: true },
    })
    const old = await context.prisma.passkeyCredential.create({
      data: {
        userId: user.id,
        rpId,
        credentialId: 'old-fixture-credential',
        publicKey: Buffer.alloc(8),
        name: 'Old fixture key',
        backupEligible: false,
        backedUp: false,
        transports: [],
      },
    })
    await post('forgot-password').set(headers).send({ email }).expect(200)
    const token = tokenFromMessage(messages, email, 'passkey-recovery')
    await post('reset-password').set(headers).send({ token, password }).expect(401)
    const entry = await browserEntry()
    await post('passkeys/mail/recover-password').set(entry).send({ token, password }).expect(204)
    await post('passkeys/mail/recover-password').set(entry).send({ token, password }).expect(401)
    const revoked = await context.prisma.passkeyCredential.findUniqueOrThrow({
      where: { id: old.id },
    })
    expect(revoked.revokedAt).toBeInstanceOf(Date)
    const recovered = { action: 'auth.passkey_recovered', actorId: user.id, targetId: user.id }
    const event = await context.prisma.auditLog.findFirstOrThrow({ where: recovered })
    expect(event.metadata).toMatchObject({ operationId: expect.any(String), endSessions: true })
    expect(event.metadata).not.toHaveProperty('credentialRecordId')
    expect(
      await context.prisma.notification.count({
        where: { recipientUserId: user.id, type: 'account.passkey_changed' },
      })
    ).toBe(1)
    await post('login').send({ email, password }).expect(200)
  })

  it('creates a replacement key from the delivered recovery link and rejects the old credential', async () => {
    const email = 'passkey-recovery-key@example.test'
    await context.prisma.passkeyPolicy.update({
      where: { id: 'platform' },
      data: { enabled: true, generation: 4 },
    })
    const user = await context.prisma.user.create({
      data: { email, emailCanonical: email, emailVerified: true, passkeyRegistration: true },
    })
    const first = virtualPasskey(origin)
    const old = await context.prisma.passkeyCredential.create({
      data: {
        userId: user.id,
        rpId,
        credentialId: first.id,
        publicKey: first.publicKey,
        name: 'Old fixture key',
        backupEligible: false,
        backedUp: false,
        transports: [],
      },
    })
    const oldHandle = privateValue()
    await context.prisma.passkeySubject.create({
      data: { userId: user.id, rpId, handle: oldHandle },
    })
    await post('forgot-password').set(headers).send({ email }).expect(200)
    const token = tokenFromMessage(messages, email, 'passkey-recovery')
    const entry = await browserEntry()
    const { body: options } = await post('passkeys/mail/options')
      .set(entry)
      .send({ token, purpose: 'loss' })
      .expect(200)
    const replacement = virtualPasskey(origin)
    await post('passkeys/mail/recover-key')
      .set(entry)
      .send({
        attemptId: options.attemptId,
        response: replacement.registration(options.options.challenge),
      })
      .expect(204)
    const active = await context.prisma.passkeyCredential.findMany({
      where: { userId: user.id, revokedAt: null },
      select: { credentialId: true },
    })
    expect(active).toEqual([{ credentialId: replacement.id }])
    const revoked = await context.prisma.passkeyCredential.findUniqueOrThrow({
      where: { id: old.id },
    })
    expect(revoked.revokedAt).toBeInstanceOf(Date)
    const login = await browserEntry()
    const { body: assertion } = await post('passkeys/login/options').set(login).send({}).expect(200)
    for (const [authenticator, handle, status] of [
      [first, oldHandle, 401],
      [replacement, options.options.user.id, 202],
    ] as const) {
      await post('passkeys/login/verify')
        .set(login)
        .send({
          attemptId: assertion.attemptId,
          response: authenticator.assertion(assertion.options.challenge, handle, 5),
        })
        .expect(status)
    }
  })
})
