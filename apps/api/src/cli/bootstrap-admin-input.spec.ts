import { bootstrapConfig } from './bootstrap-admin-input'

describe('first administrator command', () => {
  const args = ['--user-id', 'account-id']
  const connectionString = 'postgresql://localhost/app?sslmode=verify-full'
  const env = { NODE_ENV: 'production', MIGRATION_DATABASE_URL: connectionString }

  it('accepts one exact account and a direct owner URL', () => {
    expect(bootstrapConfig(['--', ...args], env)).toEqual({
      userId: 'account-id',
      connectionString,
    })
    for (const invalid of [
      [],
      [...args, ...args],
      [...args, '--force'],
      [...args, '--email', 'a@example.test'],
      ['--user-id', ' '],
    ])
      expect(() => bootstrapConfig(invalid, env)).toThrow()
  })

  it('never falls back to runtime credentials or ambiguous TLS settings', () => {
    expect(() => bootstrapConfig(args, { MIGRATION_DATABASE_URL: connectionString })).toThrow()
    for (const url of [
      '',
      undefined,
      'postgresql://localhost/',
      'postgresql://localhost/app',
      connectionString + '&sslmode=disable',
      connectionString + '&ssl=false',
      connectionString + '&host=other',
    ])
      expect(() =>
        bootstrapConfig(args, {
          ...env,
          DATABASE_URL: connectionString,
          MIGRATION_DATABASE_URL: url,
        })
      ).toThrow()
  })
})
