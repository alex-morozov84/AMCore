// @vitest-environment node
import { inspect } from 'node:util'

import type * as Redis from '@redis/client'
import { ConnectionTimeoutError, createClient, SocketClosedUnexpectedlyError } from '@redis/client'
import { afterEach, expect, it, vi } from 'vitest'

import { FakeVaultClient } from './test-vault-redis-fakes'
import { runVaultRedis, stopVaultRedis } from './vault-redis'

vi.mock('server-only', () => ({}))
vi.mock('@redis/client', async (importOriginal) => ({
  ...(await importOriginal<typeof Redis>()),
  createClient: vi.fn(),
}))

afterEach(() => {
  stopVaultRedis()
  vi.resetAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it('logs only the event, generation and fixed code for each Redis client error', async () => {
  const client = new FakeVaultClient()
  vi.stubEnv('REDIS_URL', 'redis://vault.example.invalid:6379')
  vi.mocked(createClient).mockReturnValue(
    client.asClient() as unknown as ReturnType<typeof createClient>
  )
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)

  await expect(runVaultRedis((redis) => redis.ping())).resolves.toBe('PONG')
  client.emit('error', new ConnectionTimeoutError())
  client.emit('error', new SocketClosedUnexpectedlyError())
  const unknown = new Error('test-message-marker at vault.example.invalid', {
    cause: new Error('test-session-marker'),
  })
  unknown.stack = 'test-stack-marker'
  client.emit('error', unknown)

  const event = '[bff] Vault Redis client error'
  expect(log.mock.calls).toStrictEqual([
    [event, { generation: 0, code: 'ConnectionTimeoutError' }],
    [event, { generation: 0, code: 'SocketClosedUnexpectedlyError' }],
    [event, { generation: 0, code: 'unknown' }],
  ])
  const output = inspect(log.mock.calls, { depth: null })
  for (const marker of [
    'test-message-marker',
    'vault.example.invalid',
    'test-session-marker',
    'test-stack-marker',
  ]) {
    expect(output).not.toContain(marker)
  }
})
