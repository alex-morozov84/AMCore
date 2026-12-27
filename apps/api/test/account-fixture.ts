import type { INestApplication } from '@nestjs/common'
import * as argon2 from 'argon2'
import request, { type Response } from 'supertest'

import { DEFAULT_LOCALE, type RegisterInput } from '@amcore/shared'

import { EmailIdentityService } from '../src/core/auth/email-identity.service.js'
import { SessionService } from '../src/core/auth/session.service.js'
import { TokenService } from '../src/core/auth/token.service.js'
import { EnvService } from '../src/env/env.service.js'
import type { Session, User } from '../src/generated/prisma/client.js'
import { PrismaService } from '../src/prisma/index.js'

export async function prepareAccount(
  app: INestApplication,
  { email, password, name, locale = DEFAULT_LOCALE }: RegisterInput
): Promise<User> {
  const identity = app.get(EmailIdentityService)
  return app.get(PrismaService).user.create({
    data: {
      email: identity.normalizeForStorage(email),
      emailCanonical: identity.canonicalize(email),
      emailVerified: false,
      passwordHash: await argon2.hash(password),
      name,
      locale,
    },
  })
}

export async function signInFixtureAccount(
  app: INestApplication,
  input: RegisterInput
): Promise<Response> {
  const agent = request(app.getHttpServer())
  // Keep the HTTP creation witness on builds with public signup.
  if (app.get(EnvService).get('AUTH_PUBLIC_SIGNUP_ENABLED')) {
    return agent.post('/auth/register').send(input).expect(201)
  }
  await prepareAccount(app, input)
  return agent
    .post('/auth/login')
    .send({ email: input.email, password: input.password })
    .expect(200)
}

/** Set up the pre-publication session format used by older direct clients. */
export async function prepareLegacySession(
  app: INestApplication,
  input: RegisterInput
): Promise<{ user: User; session: Session; accessToken: string; refreshToken: string }> {
  const tokens = app.get(TokenService)
  const db = app.get(PrismaService)
  let accessToken: string, refreshToken: string
  if (app.get(EnvService).get('AUTH_PUBLIC_SIGNUP_ENABLED')) {
    const { headers, body } = await signInFixtureAccount(app, input)
    accessToken = body.accessToken
    const cookies = headers['set-cookie']
    if (!Array.isArray(cookies)) throw new Error('Missing registration cookie')
    const cookie = cookies.find((value) => value.startsWith('refresh_token='))
    if (!cookie) throw new Error('Missing refresh_token')
    refreshToken = cookie.split(';')[0]!.slice('refresh_token='.length)
  } else {
    const { id: sub, email, systemRole } = await prepareAccount(app, input)
    const issued = await app.get(SessionService).createSession({ userId: sub })
    refreshToken = issued.refreshToken
    accessToken = tokens.generateAccessToken({ sub, email, systemRole, sid: issued.session.id })
  }
  const { sub, sid } = tokens.verifyAccessToken(accessToken)
  const where = { id: sid, userId: sub, refreshToken: tokens.hashRefreshToken(refreshToken) }
  const session = await db.session.findUniqueOrThrow({ where, include: { user: true } })
  expect(await db.authSessionFamily.count({ where: { id: session.familyId } })).toBe(0)
  return { user: session.user, session, refreshToken, accessToken }
}
