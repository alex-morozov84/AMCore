import { randomUUID } from 'node:crypto'

import { jest } from '@jest/globals'
import * as argon2 from 'argon2'
import request from 'supertest'

import * as shared from '@amcore/shared'

import type { Prisma } from '../src/generated/prisma/client.js'

import type { E2ETestContext } from './helpers.js'

const key = '<fake-staff-browser-transport-key-at-least-32>'
const password = '<fake-valid-http-password-Long123!>'
const headers = shared.BROWSER_AUTH_HEADERS
let context: E2ETestContext
let grant: Awaited<ReturnType<typeof aclFixture>>
const check = jest.fn(async (db: Prisma.TransactionClient, userId: string) =>
  Boolean(await db.memberRole.findFirst({ where: { roleId: grant.role.id, member: { userId } } }))
)

// Select only the build inputs before importing the application. Exercise the real guards and DB.
jest.unstable_mockModule('@amcore/shared', () => ({
  ...shared,
  PRODUCT_ADMIN_CONFIG: { ...shared.PRODUCT_ADMIN_CONFIG, mode: 'host' },
  PRODUCT_ACCESS: {
    signup: { mode: 'closed', reason: 'invitation only' },
    organizationCreation: { mode: 'closed', reason: 'operator only' },
  },
}))
jest.unstable_mockModule('../src/product/staff-admission.js', () => ({
  productStaffAdmission: { mode: 'restricted', check },
}))
const { seedSystemRoles, setupE2ETest, teardownE2ETest } = await import('./helpers.js')
const { aclFixture } = await import('./org-acl-freshness.fixture.js')
const { signInFixtureAccount } = await import('./account-fixture.js')
const { mfaCredential } = await import('../src/core/auth/mfa/mfa-secrets.js')
const { SessionService } = await import('../src/core/auth/session.service.js')
const { prepareOperatorCode, verifyOperatorCode } = await import('./operator-auth.fixture.js')
const { TokenService } = await import('../src/core/auth/token.service.js')
const { MfaAuthorityReader } = await import('../src/core/auth/mfa/mfa-authority-reader.service.js')
const { browserRequestBinding } = await import('../src/core/auth/mfa/browser-binding.js')

beforeAll(async () => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    FRONTEND_URL: 'https://site.example.test',
    PRODUCT_ADMIN_ORIGIN: 'https://staff.example.test',
    WEB_FRONTEND_CONTEXT_KEY: key,
    AUTH_PUBLIC_SIGNUP_ENABLED: 'false',
    ORG_SELF_SERVICE_CREATION_ENABLED: 'false',
  })
  context = await setupE2ETest()
  await seedSystemRoles(context.prisma)
}, 120000)

afterAll(async () => {
  jest.restoreAllMocks()
  if (context) await teardownE2ETest(context)
}, 120000)

const http = () => request(context.app.getHttpServer())
async function beginStaffLogin(operator = false) {
  grant = await aclFixture(context)
  await grant.member()
  const { id, email } = grant.target
  const passwordHash = await argon2.hash(password)
  const systemRole = operator ? 'SUPER_ADMIN' : 'USER'
  await context.prisma.user.update({ where: { id }, data: { passwordHash, systemRole } })
  const code = operator && (await prepareOperatorCode(context, email))
  const transport = { [headers.key]: key, [headers.audience]: 'staff' }
  const boot = await http()
    .post('/auth/browser-publications/bootstrap')
    .set(transport)
    .send({})
    .expect(200)
  const proof = {
    ...transport,
    [headers.binding]: boot.body.binding,
    [headers.contextId]: boot.body.view.contextId,
    [headers.generation]: String(boot.body.view.generation),
  }
  const login = await http().post('/auth/login').set(proof).send({ email, password }).expect(202)
  proof[headers.generation] = String(login.body.browser.generation)
  const command = { purpose: 'login', operationId: randomUUID(), vaultBinding: mfaCredential() }
  const pending = (path: string) =>
    http()
      .post('/auth/mfa/' + path)
      .set(proof)
      .set('x-mfa-continuation', login.body.continuation)
  if (code) await verifyOperatorCode(pending('verify'), code)
  return { proof, pending, command, issue: () => pending('complete').send(command) }
}

async function issueStaffSession(operator = false) {
  const { proof, pending, command, issue } = await beginStaffLogin(operator)
  await grant.assign()
  const { body, headers: response } = await issue().expect(200)
  const { accessToken, publication } = body
  const { familyId, receipt } = publication
  const cookies = response['set-cookie']
  if (!Array.isArray(cookies)) throw new Error('Missing staff cookie')
  const cookie = cookies.find((v) => v.startsWith('refresh_token='))!.split(';')[0]!
  const publish = () =>
    pending('publication/acknowledge').send({ ...command, accessToken, receipt })
  const me = () => http().get('/auth/me').set(proof).auth(accessToken, { type: 'bearer' })
  const refresh = () => http().post('/auth/refresh').set(proof).set('Cookie', cookie)
  const raw = cookie.slice('refresh_token='.length)
  const probe = () =>
    http()
      .post('/auth/browser-publications/probe')
      .set(proof)
      .send({ refreshToken: raw, familyId, securityVersion: 0 })
  return { publish, me, refresh, probe, familyId, proof, accessToken, raw }
}

it('denies both closed actions but permits a prepared ordinary login without staff access', async () => {
  const email = 'ordinary@example.test'
  const input = { email, password }
  check.mockClear()
  const denial = await http().post('/auth/register').send(input).expect(403)
  expect(denial.body.errorCode).toBe('PUBLIC_SIGNUP_DISABLED')
  expect(await context.prisma.user.count({ where: { email } })).toBe(0)
  const { body } = await signInFixtureAccount(context.app, input)
  expect(body.user.emailVerified).toBe(false)
  const creation = await http()
    .post('/organizations')
    .auth(body.accessToken, { type: 'bearer' })
    .send({ name: 'Unavailable shop' })
    .expect(403)
  expect(creation.body.errorCode).toBe('ORGANIZATION_CREATION_DISABLED')
  expect(await context.prisma.organization.count({ where: { name: 'Unavailable shop' } })).toBe(0)
  expect(check).not.toHaveBeenCalled()
})

it('does not issue a family without the live grant or while the grant is unavailable', async () => {
  const { issue } = await beginStaffLogin()
  expect((await issue().expect(403)).headers['set-cookie']).toBeUndefined()
  check.mockRejectedValueOnce(new Error('grant read unavailable'))
  await issue().expect(503)
  expect(await context.prisma.authSessionFamily.count({ where: { userId: grant.target.id } })).toBe(
    0
  )
})

it('checks the grant before first publication, exact replay, probe and reuse of the same JWT', async () => {
  const { publish, me, probe, familyId } = await issueStaffSession()
  await grant.remove()
  await publish().expect(409)
  const family = () =>
    context.prisma.authSessionFamily.findUniqueOrThrow({
      where: { id: familyId },
      include: { user: true },
    })
  expect(await family()).toMatchObject({ publicationState: 'pending', user: { lastLoginAt: null } })
  await grant.assign()
  await publish().expect(200)
  await publish().expect(200)
  await probe().expect(200)
  await me().expect(200)
  check.mockRejectedValueOnce(new Error('grant read unavailable'))
  await me().expect(503)
  await me().expect(200)
  const before = await grant.version()
  await grant.remove()
  expect(await grant.version()).toBeGreaterThan(before)
  expect((await publish().expect(409)).body.errorCode).toBe('SESSION_CHANGED')
  expect((await me().expect(401)).body.errorCode).toBe('AUTH_CONTEXT_CHANGED')
  await probe().expect(401)
  expect((await family()).publicationState).toBe('published')
  await grant.assign()
  await me().expect(200)
})

it('rechecks after RefreshTokenGuard and before either rotation write', async () => {
  const { publish, refresh, familyId } = await issueStaffSession()
  await publish().expect(200)
  const sessions = context.app.get(SessionService)
  const rotate = sessions.rotateRefreshToken.bind(sessions)
  const call = jest
    .spyOn(sessions, 'rotateRefreshToken')
    .mockImplementationOnce(async (...args) => {
      await grant.remove()
      return rotate(...args)
    })
  expect((await refresh().expect(409)).body.errorCode).toBe('SESSION_CHANGED')
  expect(call).toHaveBeenCalledTimes(1)
  call.mockRestore()
  expect(
    await context.prisma.session.findMany({ where: { familyId }, select: { revokedAt: true } })
  ).toEqual([{ revokedAt: null }])
  await grant.assign()
  await refresh().expect(200)
})

it('uses the caller transaction, including uncommitted changes, and checks both queue credentials', async () => {
  const { publish, proof, accessToken, raw } = await issueStaffSession(true)
  await publish().expect(200)
  const { BullBoardAuthService } =
    await import('../src/infrastructure/queue/dashboard/bull-board-auth.service.js')
  const { BullBoardBearerAuthService } =
    await import('../src/infrastructure/queue/dashboard/bull-board-bearer-auth.service.js')
  const cookie = () => context.app.get(BullBoardAuthService).verifyAccess(raw, { headers: proof })
  const bearer = () =>
    context.app.get(BullBoardBearerAuthService).verify(accessToken, { headers: proof })
  expect(await cookie()).toBe('authorized')
  expect((await bearer()).kind).toBe('authorized')
  const claims = context.app.get(TokenService).verifyAccessToken(accessToken)
  const binding = browserRequestBinding(proof[headers.binding], 'staff', {
    contextId: proof[headers.contextId],
    generation: Number(proof[headers.generation]),
  })
  const read = (db: Prisma.TransactionClient) =>
    new MfaAuthorityReader(db).readForSensitiveAction(claims, binding, 60)
  expect((await read(context.prisma)).kind).toBe('admitted')
  const rollback = new Error('test rollback')
  await expect(
    context.prisma.$transaction(async (tx) => {
      await tx.memberRole.deleteMany({ where: { roleId: grant.role.id } })
      expect(await read(tx)).toEqual({ kind: 'denied', reason: 'session_changed' })
      throw rollback
    })
  ).rejects.toBe(rollback)
  expect((await read(context.prisma)).kind).toBe('admitted')
  await grant.remove()
  expect(await cookie()).toBe('session_changed')
  expect((await bearer()).kind).toBe('session_changed')
})
