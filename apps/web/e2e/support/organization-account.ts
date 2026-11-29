import { randomUUID } from 'node:crypto'

import { activeTarget, guardedSql } from './managed-target.mjs'

export function prepareAdminOrganization(userId: string, name: string) {
  if (activeTarget().purpose !== 'e2e') {
    throw new Error('Organization fixtures require an isolated E2E stand')
  }
  const id = `c${randomUUID().replaceAll('-', '').slice(0, 24)}`
  guardedSql(
    `WITH organization AS (
       INSERT INTO core.organizations (id,name,slug,"updatedAt")
       VALUES (:'id',:'name',:'id',now()) RETURNING id
     ), member AS (
       INSERT INTO core.org_members (id,"userId","organizationId")
       SELECT :'member',:'user',id FROM organization RETURNING id
     )
     INSERT INTO core.member_roles (id,"memberId","roleId")
     SELECT :'grant',id,(SELECT id FROM core.roles
       WHERE name = 'ADMIN' AND "isSystem" AND "organizationId" IS NULL)
     FROM member;`,
    { id, name, user: userId, member: randomUUID(), grant: randomUUID() }
  )
  return { id, name }
}
