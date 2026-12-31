import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  mkdtemp,
  mkdir,
  writeFile,
  chmod,
  stat,
  rm,
  symlink,
  link,
  readdir,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { cleanEnvironment } from './process.mjs'
import { readKey, storeKey, serviceName } from './ai-key.mjs'
import { withAiLock } from './ai.mjs'
import { root } from './state.mjs'

const marker = 'local-only-fixture'
async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'openai-stand-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const dir = join(home, '.amcore', 'secrets', 'ai')
  return { home, dir, file: join(dir, 'openai') }
}

test('stand key stays outside the checkout, owner-only and reusable after rotation', async (t) => {
  const { home, dir, file } = await fixture(t)
  await storeKey('openai', home, marker)
  assert.equal((await stat(dir)).mode & 0o777, 0o700)
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  assert.equal(await readKey('openai', home), marker)
  await storeKey('openai', home, 'replacement')
  assert.equal(await readKey('openai', home), 'replacement')
  assert.deepEqual(await readdir(dir), ['openai'])
  await chmod(file, 0o644)
  await assert.rejects(readKey('openai', home), /Unsafe/)
  await chmod(file, 0o600)
  await link(file, join(home, 'alias'))
  await assert.rejects(readKey('openai', home), /Unsafe/)
})

test('rejects links, public directories and multiline input without echo', async (t) => {
  const { home, dir, file } = await fixture(t)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await chmod(dir, 0o755)
  await assert.rejects(storeKey('openai', home, marker), /Unsafe/)
  await chmod(dir, 0o700)
  await assert.rejects(
    storeKey('openai', home, marker + '\nmore'),
    (e) => !e.message.includes(marker)
  )
  const other = join(home, 'other')
  await writeFile(other, marker, { mode: 0o600 })
  await symlink(other, file)
  await assert.rejects(readKey('openai', home), { code: 'ELOOP' })
})

test('setup requires private interactive input and enable requires an explicit stand', () => {
  const env = cleanEnvironment({}, { ...process.env, OPENAI_API_KEY: marker })
  assert.equal(env.OPENAI_API_KEY, undefined)
  for (const args of [
    ['setup', 'openai'],
    ['setup', '../invalid'],
    ['enable'],
    ['disable'],
    ['setup', 'openai', '--id', 'example'],
  ]) {
    const result = spawnSync(process.execPath, ['scripts/stand.mjs', 'ai', ...args], {
      cwd: root,
      env,
      input: marker,
      encoding: 'utf8',
    })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /private terminal|ai setup|Choose an AI provider/)
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(marker))
  }
})

test('a concurrent revoke cannot report success while setup is reading the key', async (t) => {
  const { home } = await fixture(t)
  const other = await fixture(t)
  const paused = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const enable = withAiLock(home, async () => {
    paused.resolve()
    await resume.promise
    throw new Error('interrupted')
  })
  await Promise.race([paused.promise, enable])
  try {
    await assert.rejects(
      withAiLock(home, () => assert.fail()),
      /Cannot lock/
    )
    await withAiLock(other.home, () => true)
  } finally {
    resume.resolve()
    await assert.rejects(enable, /interrupted/)
  }
  assert.equal(await withAiLock(home, () => 'off'), 'off')
})

test('provider keys stay separate across rotation', async (t) => {
  const { home } = await fixture(t)
  await storeKey('anthropic', home, marker)
  await storeKey('openai', home, 'other')
  assert.equal(await readKey('anthropic', home), marker)
  assert.equal(await readKey('openai', home), 'other')
  await assert.rejects(readKey('../openai', home), /Unsupported/)
})

test('new services need no list and compatible keys bind to one exact endpoint', async (t) => {
  const { home } = await fixture(t)
  const name = serviceName('future-provider')
  await storeKey(name, home, marker)
  assert.equal(await readKey(name, home), marker)
  assert.equal(
    serviceName('https://provider.invalid/v1/'),
    'compatible-28e3d080814ab7fc7b110e81fdac6063c7134e4c648c088e725e8a1079d07e4b'
  )
  for (const name of [
    'mock',
    'openai_compatible',
    'compatible-other',
    '../key',
    'https://user@provider.invalid',
    'https://provider.invalid?query',
    'http://provider.invalid',
  ])
    assert.throws(() => serviceName(name), /Choose/)
})
