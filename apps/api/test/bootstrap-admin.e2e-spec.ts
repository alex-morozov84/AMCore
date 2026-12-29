import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'

import { bootstrapAdmin } from '../src/core/admin/bootstrap-admin.js'
import { PrismaClient } from '../src/generated/prisma/client.js'
import { acquireXactLock, type PrismaService } from '../src/prisma/index.js'

import { waitForDatabaseWaiter } from './establishment-race-barrier.js'
import { authorityReader, createAuthorityAccount } from './mfa-authority.fixture.js'
import { MfaProofFixture } from './mfa-proof.fixture.js'

describe('First platform administrator', () => {
  const fixture = new MfaProofFixture()
  let db: PrismaClient
  let baseline: number
  beforeAll(async () => {
    await fixture.start()
    db = fixture.clients[0]!
    await db.$executeRawUnsafe('CREATE ROLE middle_role')
    await db.$executeRawUnsafe("CREATE ROLE limited LOGIN PASSWORD 'fixture-only'")
    await db.$executeRawUnsafe('GRANT USAGE ON SCHEMA core TO limited')
    await db.$executeRawUnsafe(
      'GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA core TO limited'
    )
    await db.$executeRawUnsafe('GRANT middle_role TO limited')
    await db.$executeRawUnsafe(
      "ALTER DATABASE mfa_test SET default_transaction_isolation = 'repeatable read'"
    )
  }, 120000)
  afterAll(() => fixture.close(), 60000)
  beforeEach(async () => {
    await db.user.deleteMany()
    await db.browserAuthContext.deleteMany()
    baseline = await db.auditLog.count()
    await db.mfaProtocol.upsert({
      where: { id: 'platform' },
      create: { state: 'active' },
      update: { state: 'active', version: 1 },
    })
  })

  async function account(email = 'first@example.test', protectedAccount = false) {
    const f = await createAuthorityAccount(fixture, protectedAccount, email)
    const userId = f.user.id
    await db.user.update({
      where: { id: userId },
      data: { emailVerified: true, systemRole: 'USER' },
    })
    return { ...f, intent: { userId, email, database: 'mfa_test' } }
  }

  it('replaces old authority once even after a lost response', async () => {
    const { intent, claims, requestBinding, family, session, flow } = await account()
    const { userId } = intent
    const reader = authorityReader(db)
    expect(await reader.readForRuntime(claims, requestBinding)).not.toMatchObject({
      kind: 'denied',
    })
    await bootstrapAdmin(db, { ...intent, email: intent.email.toUpperCase() })
    expect(await bootstrapAdmin(db, intent)).toBe('unchanged')
    expect(await bootstrapAdmin(db, { ...intent, email: 'wrong@example.test' })).toBe(
      'account_mismatch'
    )
    expect(await reader.readForRuntime(claims, requestBinding)).toMatchObject({ kind: 'denied' })
    expect(await db.user.findUnique({ where: { id: userId } })).toMatchObject({
      systemRole: 'SUPER_ADMIN',
    })
    expect(await db.mfaAccount.findUnique({ where: { userId } })).toMatchObject({
      securityVersion: 4,
      setupComplete: false,
    })
    expect(await db.authSessionFamily.findUnique({ where: { id: family.id } })).toMatchObject({
      revokedAt: expect.any(Date),
    })
    expect(await db.session.findUnique({ where: { id: session.id } })).toMatchObject({
      revokedAt: expect.any(Date),
      revocationReason: 'security-reset',
    })
    expect(await db.mfaFlow.findUnique({ where: { id: flow.id } })).toMatchObject({
      state: 'retired',
    })
    expect(await db.auditLog.findMany({ where: { targetId: userId } })).toEqual([
      expect.objectContaining({
        action: 'admin.user.system_role_changed',
        actorType: 'SYSTEM',
        targetId: userId,
        targetType: 'USER',
        metadata: {
          beforeSystemRole: 'USER',
          afterSystemRole: 'SUPER_ADMIN',
          actorDatabaseRole: 'test',
        },
      }),
    ])
  })

  it('refuses mismatched, ineligible and unsupported targets before writing', async () => {
    const { intent } = await account()
    const where = { id: intent.userId }
    expect(await bootstrapAdmin(db, { ...intent, database: 'other' })).toBe('database_mismatch')
    expect(await bootstrapAdmin(db, { ...intent, userId: 'absent' })).toBe('account_mismatch')
    expect(await bootstrapAdmin(db, { ...intent, email: 'other@example.test' })).toBe(
      'account_mismatch'
    )
    for (const data of [{ emailVerified: false }, { emailVerified: true, passwordHash: null }]) {
      await db.user.update({ where, data })
      expect(await bootstrapAdmin(db, intent)).toBe('account_ineligible')
    }
    await db.user.update({ where, data: { passwordHash: 'fixture' } })
    for (const data of [{ state: 'prepared' }, { state: 'active', version: 2 }]) {
      await db.mfaProtocol.update({ where: { id: 'platform' }, data })
      expect(await bootstrapAdmin(db, intent)).toBe('mfa_unavailable')
    }
    await db.mfaProtocol.deleteMany()
    expect(await bootstrapAdmin(db, intent)).toBe('mfa_unavailable')
    await db.mfaAccount.update({ where: { userId: where.id }, data: { emergencyRequired: true } })
    expect(await bootstrapAdmin(db, intent)).toBe('account_ineligible')
    expect(await db.auditLog.count()).toBe(baseline)
    expect(await db.user.count({ where: { systemRole: 'SUPER_ADMIN' } })).toBe(0)
  })

  it.each([true, false])('serializes competing commands, same target = %s', async (same) => {
    const a = await account()
    const b = same ? a : await account('second@example.test')
    const results = await Promise.all([
      bootstrapAdmin(db, a.intent),
      bootstrapAdmin(fixture.clients[1]!, b.intent),
    ])
    expect(results.sort()).toEqual(['granted', same ? 'unchanged' : 'admin_exists'].sort())
    expect(await db.auditLog.count()).toBe(baseline + 1)
    expect(await db.user.count({ where: { systemRole: 'SUPER_ADMIN' } })).toBe(1)
  })

  it('sees a role granted while waiting even under a repeatable-read server default', async () => {
    const a = await account()
    const b = await account('second@example.test')
    let result!: Promise<string>
    await db.$transaction(async (tx) => {
      await acquireXactLock(tx, 'system-role:SUPER_ADMIN')
      result = bootstrapAdmin(fixture.clients[1]!, a.intent)
      await waitForDatabaseWaiter(db as unknown as PrismaService)
      await tx.user.update({ where: { id: b.user.id }, data: { systemRole: 'SUPER_ADMIN' } })
    })
    expect(await result).toBe('admin_exists')
    expect(await db.auditLog.count()).toBe(baseline)
  })

  it('checks eligibility after the account lock and fails closed on a prolonged role lock', async () => {
    const { intent } = await account()
    let result!: Promise<string>
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: intent.userId }, data: { emailVerified: false } })
      result = bootstrapAdmin(fixture.clients[1]!, intent)
      await waitForDatabaseWaiter(db as unknown as PrismaService)
    })
    expect(await result).toBe('account_ineligible')
    await db.user.update({ where: { id: intent.userId }, data: { emailVerified: true } })
    await db.$transaction(async (tx) => {
      await acquireXactLock(tx, 'system-role:SUPER_ADMIN')
      await expect(bootstrapAdmin(fixture.clients[1]!, intent)).rejects.toThrow()
    })
    expect(await db.auditLog.count()).toBe(baseline)
    expect(await db.user.findFirst()).toMatchObject({ systemRole: 'USER' })
  })

  it('rolls back role, epoch and revocations when audit fails, preserving factors', async () => {
    const { intent, flow, session, family } = await account(undefined, true)
    const where = { userId: intent.userId }
    const factor = await db.mfaFactor.findUniqueOrThrow({ where })
    await db.$executeRawUnsafe(
      'ALTER TABLE core.audit_log ADD CONSTRAINT block_audit CHECK (false) NOT VALID'
    )
    try {
      await expect(bootstrapAdmin(db, intent)).rejects.toThrow()
    } finally {
      await db.$executeRawUnsafe('ALTER TABLE core.audit_log DROP CONSTRAINT block_audit')
    }
    expect(await db.user.findFirst()).toMatchObject({ systemRole: 'USER' })
    expect(await db.mfaAccount.findUnique({ where })).toMatchObject({ securityVersion: 3 })
    expect(await db.mfaFlow.findFirst()).toEqual(flow)
    expect(await db.authSessionFamily.findFirst()).toEqual(family)
    expect(await db.session.findFirst()).toEqual(session)
    expect(await bootstrapAdmin(db, intent)).toBe('granted')
    expect(await db.mfaFactor.findUnique({ where })).toEqual(factor)
  })

  it('requires owner membership at both admission and commit', async () => {
    const { intent } = await account()
    const uri = new URL(fixture.connectionUri)
    uri.username = 'limited'
    uri.password = 'fixture-only'
    const pool = new Pool({ connectionString: uri.toString() })
    const limited = new PrismaClient({ adapter: new PrismaPg(pool) })
    try {
      await expect(bootstrapAdmin(limited, intent)).rejects.toMatchObject({ status: 403 })
      await db.$executeRawUnsafe('GRANT test TO middle_role')
      let result!: Promise<string>
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`LOCK TABLE core.audit_log IN ACCESS EXCLUSIVE MODE`
        result = bootstrapAdmin(limited, intent)
        await waitForDatabaseWaiter(db as unknown as PrismaService)
        await tx.$executeRaw`REVOKE test FROM middle_role`
      })
      await expect(result).rejects.toMatchObject({ status: 403 })
      expect(await db.auditLog.count()).toBe(baseline)
      expect(await db.user.findFirst()).toMatchObject({ systemRole: 'USER' })
      await db.$executeRawUnsafe('GRANT test TO middle_role')
      expect(await bootstrapAdmin(limited, intent)).toBe('granted')
    } finally {
      await limited.$disconnect()
      await pool.end()
    }
  })
})
