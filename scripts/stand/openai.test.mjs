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
import { readKey, storeKey } from './openai-key.mjs'
import { withOpenaiLock } from './openai.mjs'
import { root } from './state.mjs'

const marker = 'local-only-fixture'
async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'openai-stand-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const dir = join(home, '.amcore', 'secrets')
  return { home, dir, file: join(dir, 'openai') }
}

test('stand key stays outside the checkout, owner-only and reusable after rotation', async (t) => {
  const { home, dir, file } = await fixture(t)
  await storeKey(home, marker)
  assert.equal((await stat(dir)).mode & 0o777, 0o700)
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  assert.equal(await readKey(home), marker)
  await storeKey(home, 'replacement')
  assert.equal(await readKey(home), 'replacement')
  assert.deepEqual(await readdir(dir), ['openai'])
  await chmod(file, 0o644)
  await assert.rejects(readKey(home), /Unsafe/)
  await chmod(file, 0o600)
  await link(file, join(home, 'alias'))
  await assert.rejects(readKey(home), /Unsafe/)
})

test('rejects links, public directories and multiline input without echo', async (t) => {
  const { home, dir, file } = await fixture(t)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await chmod(dir, 0o755)
  await assert.rejects(storeKey(home, marker), /Unsafe/)
  await chmod(dir, 0o700)
  await assert.rejects(storeKey(home, marker + '\nmore'), (e) => !e.message.includes(marker))
  const other = join(home, 'other')
  await writeFile(other, marker, { mode: 0o600 })
  await symlink(other, file)
  await assert.rejects(readKey(home), { code: 'ELOOP' })
})

test('setup requires private interactive input and enable requires an explicit stand', () => {
  const env = cleanEnvironment({}, { ...process.env, OPENAI_API_KEY: marker })
  assert.equal(env.OPENAI_API_KEY, undefined)
  for (const args of [['setup'], ['enable'], ['disable'], ['setup', '--id', 'example']]) {
    const result = spawnSync(process.execPath, ['scripts/stand.mjs', 'openai', ...args], {
      cwd: root,
      env,
      input: marker,
      encoding: 'utf8',
    })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /private terminal|openai setup/)
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(marker))
  }
})

test('a concurrent revoke cannot report success while setup is reading the key', async (t) => {
  const { home } = await fixture(t)
  const other = await fixture(t)
  const paused = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const enable = withOpenaiLock(home, async () => {
    paused.resolve()
    await resume.promise
    throw new Error('interrupted')
  })
  await Promise.race([paused.promise, enable])
  try {
    await assert.rejects(
      withOpenaiLock(home, () => assert.fail()),
      /Cannot lock/
    )
    await withOpenaiLock(other.home, () => true)
  } finally {
    resume.resolve()
    await assert.rejects(enable, /interrupted/)
  }
  assert.equal(await withOpenaiLock(home, () => 'off'), 'off')
})
