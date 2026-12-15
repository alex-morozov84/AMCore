import type { Prisma } from '../../../generated/prisma/client.js'

/** One indexed, bounded batch. Expiry is enforced independently on the request path. */
export async function prunePasskeyIntents(
  db: Pick<Prisma.TransactionClient, '$executeRaw' | '$queryRaw'>
): Promise<{ attempts: number; mail: number; hasMore: boolean }> {
  const attempts = await db.$executeRaw`
    WITH expired AS (
      SELECT id FROM core.passkey_attempts
      WHERE "expiresAt" <= clock_timestamp()
      ORDER BY "expiresAt" LIMIT 200 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM core.passkey_attempts p USING expired WHERE p.id = expired.id
  `
  const mail = await db.$executeRaw`
    WITH expired AS (
      SELECT "tokenHash" FROM core.passkey_mail_intents
      WHERE "expiresAt" <= clock_timestamp()
      ORDER BY "expiresAt" LIMIT 200 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM core.passkey_mail_intents p USING expired WHERE p."tokenHash" = expired."tokenHash"
  `
  const [remaining] = await db.$queryRaw<{ hasMore: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM core.passkey_attempts WHERE "expiresAt" <= clock_timestamp())
        OR EXISTS (SELECT 1 FROM core.passkey_mail_intents WHERE "expiresAt" <= clock_timestamp())
        AS "hasMore"
  `
  return { attempts, mail, hasMore: remaining?.hasMore ?? false }
}
