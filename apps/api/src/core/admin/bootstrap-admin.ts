import { MFA_PROTOCOL_VERSION } from '@amcore/shared'

import type { Prisma, PrismaClient } from '../../generated/prisma/client.js'
import { acquireXactLock } from '../../prisma/index.js'
import { sanitizeAuditMetadata } from '../audit/audit-log.metadata.js'
import { EmailIdentityService } from '../auth/email-identity.service.js'
import { advanceAccountSecurity } from '../auth/mfa/mfa-invalidation.js'
import { requireOfflineMfaAuthority } from '../auth/mfa/mfa-offline-authority.js'
import { lockMfaAccounts } from '../auth/mfa/mfa-transaction.js'

type BootstrapStatus =
  | 'database_mismatch'
  | 'account_mismatch'
  | 'account_ineligible'
  | 'mfa_unavailable'
  | 'admin_exists'
  | 'unchanged'
  | 'granted'

interface BootstrapIntent {
  userId: string
  email: string
  database: string
}

async function recordGrant(
  tx: Prisma.TransactionClient,
  targetId: string,
  actorDatabaseRole: string
): Promise<void> {
  const action = 'admin.user.system_role_changed'
  const metadata = sanitizeAuditMetadata(action, {
    actorDatabaseRole,
    beforeSystemRole: 'USER',
    afterSystemRole: 'SUPER_ADMIN',
  })
  if (metadata.actorDatabaseRole !== actorDatabaseRole) throw new Error('Invalid audit actor')
  await tx.auditLog.create({
    data: {
      action,
      actorType: 'SYSTEM',
      targetType: 'USER',
      targetId,
      category: 'SECURITY',
      metadata,
    },
  })
}

async function grantFirstRole(
  tx: Prisma.TransactionClient,
  input: BootstrapIntent
): Promise<BootstrapStatus> {
  const { userId: id } = input
  await tx.$executeRaw`SET LOCAL lock_timeout = '2s'`
  const [database] = await tx.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`
  if (database?.name !== input.database) return 'database_mismatch'
  const actor = await requireOfflineMfaAuthority(tx)
  // Same order as AdminService. Read the administrator set in a new statement after waiting.
  await acquireXactLock(tx, 'system-role:SUPER_ADMIN')
  await lockMfaAccounts(tx, [id])
  await tx.$queryRaw`SELECT id FROM core.users WHERE id = ${id} FOR UPDATE`
  const user = await tx.user.findUnique({
    where: { id },
    select: {
      emailCanonical: true,
      emailVerified: true,
      passwordHash: true,
      systemRole: true,
      mfaAccount: { select: { emergencyRequired: true } },
    },
  })
  if (!user || user.emailCanonical !== new EmailIdentityService().canonicalize(input.email))
    return 'account_mismatch'
  if (user.systemRole === 'SUPER_ADMIN') return 'unchanged'
  if (await tx.user.findFirst({ where: { systemRole: 'SUPER_ADMIN' }, select: { id: true } }))
    return 'admin_exists'
  if (!user.emailVerified || !user.passwordHash || user.mfaAccount?.emergencyRequired)
    return 'account_ineligible'
  const protocol = await tx.mfaProtocol.findUnique({ where: { id: 'platform' } })
  if (protocol?.state !== 'active' || protocol.version !== MFA_PROTOCOL_VERSION)
    return 'mfa_unavailable'

  await tx.user.update({
    where: { id, systemRole: 'USER', emailVerified: true },
    data: { systemRole: 'SUPER_ADMIN' },
    select: { id: true },
  })
  await advanceAccountSecurity(tx, id)
  await recordGrant(tx, id, actor)
  if ((await requireOfflineMfaAuthority(tx)) !== actor) throw new Error('Authority changed')
  return 'granted'
}

/** Offline only. A repeat observes current state and never replays security effects. */
export function bootstrapAdmin(db: PrismaClient, input: BootstrapIntent): Promise<BootstrapStatus> {
  return db.$transaction((tx) => grantFirstRole(tx, input), {
    isolationLevel: 'ReadCommitted',
    maxWait: 2000,
    timeout: 5000,
  })
}
