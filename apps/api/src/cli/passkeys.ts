/* oxlint-disable no-console -- operator command returns bounded JSON */
import { readFile } from 'node:fs/promises'

import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'
import { z } from 'zod'

import { requireOfflineMfaAuthority } from '../core/auth/mfa/mfa-offline-authority.js'
import { passkeySitesSchema } from '../core/auth/passkeys/passkey-policy.js'
import { PrismaClient } from '../generated/prisma/client.js'
import { acquireXactLock } from '../prisma/index.js'

const inputSchema = z
  .object({
    sites: passkeySitesSchema,
    registrationMode: z.enum(['password', 'passkey']).default('password'),
  })
  .strict()

async function run(): Promise<void> {
  const [command, file, ...extra] = process.argv.slice(2)
  if (
    extra.length ||
    !['on', 'off', 'status'].includes(command ?? '') ||
    !!file !== (command === 'on')
  )
    throw new Error('Use passkeys status | off | on <configuration.json>')
  const input = file ? inputSchema.parse(JSON.parse(await readFile(file, 'utf8'))) : null
  const database = z
    .string()
    .regex(/^postgres(?:ql)?:\/\//)
    .parse(process.env.DATABASE_URL)
  const pool = new Pool({ connectionString: database, max: 1, connectionTimeoutMillis: 5000 })
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) })
  try {
    const status = await prisma.$transaction(async (tx) => {
      await requireOfflineMfaAuthority(tx)
      await acquireXactLock(tx, 'passkey-policy')
      const previous = await tx.passkeyPolicy.findUnique({ where: { id: 'platform' } })
      if (command === 'status' || (command === 'off' && !previous?.enabled)) return previous
      return tx.passkeyPolicy.upsert({
        where: { id: 'platform' },
        create: {
          enabled: input !== null,
          generation: 1,
          registrationMode: input?.registrationMode,
          sites: input?.sites,
        },
        update: {
          enabled: input !== null,
          generation: { increment: 1 },
          ...(input && { registrationMode: input.registrationMode, sites: input.sites }),
        },
      })
    })
    console.log(JSON.stringify({ enabled: false, generation: 0, ...status }))
  } finally {
    await prisma.$disconnect()
    await pool.end()
  }
}

void run().catch(() => {
  console.error(JSON.stringify({ status: 'unconfirmed', nextAction: 'inspect-passkey-policy' }))
  process.exitCode = 4
})
