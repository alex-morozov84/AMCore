import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { mailLink, SecretMailError } from '../../apps/web/e2e/support/mail-link.ts'
import { standReporters } from '../../apps/web/e2e/support/managed-target.mjs'
import { assertOrganizationSetupFixture } from './organization-setup-fixture.mjs'
import { accountArguments } from './setup-command.mjs'
import { consumeSetupMail } from './setup-mail-consume.mjs'

const m = {
  fixtureProfile: 'organization-access',
  purpose: 'e2e',
  mocked: false,
  mailCaptureKey: 'a'.repeat(64),
}

test('access permits only the dedicated real-stack file before allocation', () => {
  for (const invocation of ['preview', 'e2e --lane mocked', 'e2e --lane real-stack']) {
    const result = spawnSync(
      process.execPath,
      [
        'scripts/stand.mjs',
        ...invocation.split(' '),
        '--fixture',
        m.fixtureProfile,
        '--',
        'organization-initial-setup.spec.ts',
      ],
      { encoding: 'utf8' }
    )
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /fresh Docker E2E|exact organization-access/)
  }
})

test('access rejects previews, mocked runs, missing keys and external recipients', async () => {
  for (const override of [{ purpose: 'preview' }, { mocked: true }, { mailCaptureKey: '' }])
    assert.throws(() => assertOrganizationSetupFixture({ ...m, ...override }), /fresh Docker/)
  assert.deepEqual(standReporters(m, '/owned'), [['list', { printSteps: false }]])
  await assert.rejects(consumeSetupMail(m, 'person@example.test'), /fixture unavailable/)
})

test('account status is bound to the single owner and cannot supply SQL or accept unrelated IDs', async () => {
  const userId = 'c' + 'a'.repeat(24)
  const input = { command: 'account-status', userId }
  const lookup = (target, query, variables) => {
    assert.equal(target, m)
    assert.equal(query, `SELECT id FROM core.users WHERE "emailCanonical"=:'email';`)
    assert.deepEqual(variables, { email: 'first-admin@e2e.amcore.test' })
    return userId
  }
  assert.deepEqual(await accountArguments(m, input, lookup), [
    'account-status',
    '--user-id',
    userId,
  ])
  for (const change of [{ userId: 'other' }, { sql: 'SELECT 1' }, { userId: 'c' + 'b'.repeat(24) }])
    await assert.rejects(accountArguments(m, { ...input, ...change }, lookup), /fixture account/)
  await assert.rejects(
    accountArguments({ ...m, fixtureProfile: 'organization-setup' }, input, lookup),
    /Invalid/
  )
})

for (const route of ['invite/accept', 'verify-email']) {
  test(route + ' checks exact panel destination before navigation without exposing links', () => {
    const origin = 'https://panel.example.test'
    const language = route === 'invite/accept' ? 'en' : 'ru'
    for (const prefix of ['/manage', '/' + language]) {
      const expected = { pathname: prefix + '/' + route }
      const url = origin + expected.pathname + '?token=private-value'
      assert.equal(mailLink(url, origin, route, expected).pathname, expected.pathname)
      for (const wrong of [
        url.replace(origin, 'https://foreign.example.test'),
        url.replace(prefix, '/wrong'),
        url.replace(prefix, ''),
        url.replace(prefix, prefix + '/manage'),
        url + '&token=second',
        url + '&extra=yes',
        url.replace('private-value', ''),
      ])
        assert.throws(
          () => mailLink(wrong, origin, route, expected),
          (error) =>
            error instanceof SecretMailError &&
            !/private-value|https|example.test/.test(error.message)
        )
    }
  })
}
