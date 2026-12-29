import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'

import { bootstrapAdmin } from '../core/admin/bootstrap-admin.js'
import { PrismaClient } from '../generated/prisma/client.js'

import { bootstrapConfig, confirmBootstrap } from './bootstrap-admin-input.js'

function report(status: string, code: number): void {
  process.exitCode = code
  process.stdout.write(JSON.stringify({ status }) + '\n')
}

async function run(): Promise<void> {
  let config: ReturnType<typeof bootstrapConfig>
  let intent: Awaited<ReturnType<typeof confirmBootstrap>>
  try {
    config = bootstrapConfig(process.argv.slice(2), process.env)
    intent = await confirmBootstrap()
  } catch {
    return report('invalid_input_or_cancelled', 2)
  }

  const deadline = setTimeout(() => {
    report('unconfirmed', 4)
    process.exit(4)
  }, 20000)
  try {
    const pool = new Pool({
      connectionString: config.connectionString,
      max: 1,
      connectionTimeoutMillis: 5000,
      statement_timeout: 3500,
      query_timeout: 5000,
    })
    const db = new PrismaClient({ adapter: new PrismaPg(pool) })
    let status: string
    try {
      status = await bootstrapAdmin(db, { ...intent, userId: config.userId })
    } finally {
      try {
        await db.$disconnect()
      } finally {
        await pool.end()
      }
    }
    report(status, status === 'granted' || status === 'unchanged' ? 0 : 3)
  } finally {
    clearTimeout(deadline)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  void run().catch(() => report('unconfirmed', 4))
}
