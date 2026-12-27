import type { INestApplication } from '@nestjs/common'
import request from 'supertest'

import type { CreateOrganizationInput } from '@amcore/shared'

import { TokenService } from '../src/core/auth/token.service.js'
import { canonicalAdmin } from '../src/core/organizations/canonical-admin.js'
import { generatedOrganizationSlug } from '../src/core/organizations/organization-creation.service.js'
import { EnvService } from '../src/env/env.service.js'
import { PrismaService } from '../src/prisma/index.js'

export async function prepareOrganization(
  app: INestApplication,
  accessToken: string,
  { name, slug }: CreateOrganizationInput
): Promise<{ id: string }> {
  if (app.get(EnvService).get('ORG_SELF_SERVICE_CREATION_ENABLED')) {
    const created = await request(app.getHttpServer())
      .post('/organizations')
      .set('Authorization', 'Bearer ' + accessToken)
      .send({ name, slug })
      .expect(201)
    return { id: created.body.id }
  }
  const { sub: userId } = app.get(TokenService).verifyAccessToken(accessToken)
  const db = app.get(PrismaService)
  const roleId = await canonicalAdmin(db)
  // Ordinary data at revision zero. Never claim a bootstrap operation or audit it as one.
  return db.organization.create({
    data: {
      name,
      slug: slug ?? generatedOrganizationSlug(name, true),
      members: { create: { userId, roles: { create: { roleId } } } },
    },
    select: { id: true },
  })
}
