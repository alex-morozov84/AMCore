import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkStandard, standardProfiles } from './preview-access.mjs'
import { root } from './state.mjs'

test('all standard previews respect both product choices including the second passkey account', () => {
  const needsOrg = ['default', 'user', 'organization', 'member-api-keys', 'organization-creation']
  const all = [
    ...needsOrg,
    'organization-roles',
    'organization-establishment',
    'client-ip',
    'account-mfa-ui',
    'product-admin-three-host',
    'product-admin-console-path',
    'notification-work',
    'ai-run-control',
    'scheduled-jobs',
    'integrations',
    'login-diagnostics',
    'support-mail',
    'passkeys-user',
  ]
  const network = ['default', 'user', 'passkeys-user']
  assert.deepEqual(standardProfiles.toSorted(), all.toSorted())
  const modes = ['closed', 'configurable']
  for (const signup of modes)
    for (const creation of modes) {
      const access = { signup: { mode: signup }, organizationCreation: { mode: creation } }
      for (const profile of all)
        for (const mobile of [false, true]) {
          const check = () => checkStandard(profile, mobile, access, true, true)
          if (signup === 'closed') assert.throws(check, /public signup/)
          else if (
            creation === 'closed' &&
            (needsOrg.includes(profile) || (mobile && profile === 'passkeys-user'))
          )
            assert.throws(check, /organization creation/)
          else if (mobile && !network.includes(profile)) assert.throws(check, /desktop/)
          else check()
        }
    }
})

test('incompatible profiles fail in both entrypoints before resource or stand acquisition', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'stand-choice-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const config = 'packages/shared/src/config'
  const copy = (path) =>
    cp(join(root, path), join(cwd, path), {
      recursive: true,
      filter: (f) => !f.endsWith('.test.mjs'),
    })
  for (const path of ['scripts', config, 'packages/shared/src/constants/locales.ts'])
    await copy(path)
  await symlink(join(root, 'node_modules'), join(cwd, 'node_modules'), 'dir')
  const write = (path, data) => writeFile(join(cwd, path), data)
  await write(
    'scripts/resources/scope.mjs',
    `const reached=()=>{console.error('REACHED QUEUE');process.exit(98)}
     export {reached as registerGroup, reached as withResources, reached as releaseStandStartup,
       reached as waitForResourcePhase, reached as withDockerAttempt, reached as updateStandBuild,
       reached as standBuildOperation, reached as bypass}`
  )
  const reject = (entry, args, message) => {
    const result = spawnSync(process.execPath, ['scripts/' + entry + '.mjs', ...args], {
      cwd,
      encoding: 'utf8',
    })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, message)
    assert.equal(existsSync(join(cwd, '.amcore')), false)
  }
  const access = config + '/product-access.json'
  const closed = { mode: 'closed', reason: 'test' }
  await write(access, JSON.stringify({ signup: closed, organizationCreation: closed }))
  reject('stand', ['preview', '--profile', 'passkeys-user'], /public signup/)
  reject('stand', ['preview', '--profile', 'user', '--profile', 'user'], /Repeated/)
  reject('stand', ['preview', '--profile=default'], /Invalid/)
  reject('stand', ['preview', '--profile', ''], /empty/)
  reject('stand', ['preview', '--profile', 'unregistered'], /unavailable/)
  await write(
    'scripts/stand/product-preview.mjs',
    "export const localProfile='missing', productProfiles=new Map()"
  )
  reject('local', [], /unavailable/)
  const configurable = { mode: 'configurable' }
  await write(access, JSON.stringify({ signup: configurable, organizationCreation: closed }))
  reject('stand', ['preview'], /organization creation/)
  await write(access, JSON.stringify({ signup: configurable, organizationCreation: configurable }))
  const shared = 'apps/web/node_modules/@amcore/shared'
  await mkdir(join(cwd, shared), { recursive: true })
  await write(
    shared + '/package.json',
    JSON.stringify({ exports: { import: './index.js', require: './index.cjs' } })
  )
  await write(shared + '/index.js', 'export {}')
  reject('stand', ['preview'], /pnpm --filter @amcore\/shared build/)
})
