import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'

import { z } from 'zod'

export function bootstrapConfig(
  args: string[],
  raw: Record<string, unknown>
): { userId: string; connectionString: string } {
  const parsed = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    options: { 'user-id': { type: 'string' } },
    tokens: true,
  })
  if (parsed.tokens.length !== 1) throw new Error('Expected one user ID')
  const userId = z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,128}$/)
    .parse(parsed.values['user-id'])
  const env = z
    .object({
      MIGRATION_DATABASE_URL: z.string().min(1),
      NODE_ENV: z.enum(['production', 'development', 'test']),
    })
    .parse(raw)
  const connectionString = env.MIGRATION_DATABASE_URL
  const url = new URL(connectionString)
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.pathname.slice(1)
  )
    throw new Error('Expected direct database URL')
  // Do not let query options override the host, database or TLS choice.
  for (const key of url.searchParams.keys()) {
    if (
      !['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'schema'].includes(key) ||
      url.searchParams.getAll(key).length !== 1
    )
      throw new Error('Unsupported database option')
  }
  if (env.NODE_ENV === 'production' && url.searchParams.get('sslmode') !== 'verify-full')
    throw new Error('TLS verification required')
  return { userId, connectionString }
}

export async function confirmBootstrap(): Promise<{ email: string; database: string }> {
  const input = process.stdin
  if (!input.isTTY || !process.stderr.isTTY) throw new Error('Interactive terminal required')
  // Terminal mode disables echo. No readline output stream: Docker must not log the answers.
  const reader = createInterface({ input, terminal: true })
  const cancel = new AbortController()
  const abort = (): void => cancel.abort()
  const limit = (): void => {
    if (reader.line.length > 320) abort()
  }
  reader.on('SIGINT', abort).on('close', abort)
  input.on('data', limit)
  async function ask(prompt: string): Promise<string> {
    process.stderr.write(prompt)
    const answer = await reader.question('', { signal: cancel.signal })
    process.stderr.write('\n')
    return answer
  }
  try {
    const email = z
      .email()
      .max(320)
      .parse(await ask('Verified account email (hidden): '))
    const database = z
      .string()
      .min(1)
      .max(63)
      .parse(
        await ask('Grant SUPER_ADMIN and revoke sessions. Type database name to confirm (hidden): ')
      )
    return { email, database }
  } finally {
    input.off('data', limit)
    reader.close()
  }
}
