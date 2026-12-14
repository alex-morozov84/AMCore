import type { Prisma } from '../../../generated/prisma/client.js'

/** One indexed, bounded batch. Expiry is enforced independently on the request path. */
export async function prunePasskeyIntents(
  db: Pick<Prisma.TransactionClient, '$executeRaw'>
): Promise<{ attempts: number; mail: number }> {
  const attempts = await db.$executeRaw`
    WITH expired AS (
      SELECT id FROM core.passkey_attempts
      WHERE "expiresAt" <= clock_timestamp()
      ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM core.passkey_attempts p USING expired WHERE p.id = expired.id
  `
  const mail = await db.$executeRaw`
    WITH expired AS (
      SELECT "tokenHash" FROM core.passkey_mail_intents
      WHERE "expiresAt" <= clock_timestamp()
      ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM core.passkey_mail_intents p USING expired WHERE p."tokenHash" = expired."tokenHash"
  `
  return { attempts, mail }
}
