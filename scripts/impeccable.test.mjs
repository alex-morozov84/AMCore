import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'product-design-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'fork')
  const kit = join(base, 'kit')
  mkdirSync(kit, { mode: 0o700 })
  mkdirSync(join(root, 'scripts/lib'), { recursive: true })
  for (const name of ['impeccable', 'lib/ui-design', 'lib/actions', 'lib/team-process']) {
    copyFileSync(join(import.meta.dirname, name + '.mjs'), join(root, 'scripts', name + '.mjs'))
  }
  function reject(context, error) {
    writeFileSync(join(root, 'PROJECT_CONTEXT.md'), context)
    const result = spawnSync(
      process.execPath,
      ['scripts/impeccable.mjs', kit, '-', '-', 'verify'],
      {
        cwd: root,
        encoding: 'utf8',
      }
    )
    assert.equal(result.status, 1)
    assert.match(result.stderr, error)
  }
  return { kit, reject }
}

const fork = '- **Mode:** `downstream-product`\n'
const enabled = '- **UI design:** impeccable\n'

test('only an unambiguous product choice permits reading the kit', (t) => {
  const { kit, reject } = fixture(t)
  reject('- **Mode:** `upstream-starter`\n' + enabled, /Select impeccable/)
  reject(fork + fork + enabled, /Select impeccable/)
  rmSync(kit, { recursive: true })
  for (const prefix of ['  - ', '\t* ', '+\t']) {
    reject(fork + prefix + '**Mode:** `upstream-starter`\n' + enabled, /Select impeccable/)
  }
  reject(fork, /Select impeccable/)
  reject(fork + '- **UI design:** amcore', /Select impeccable/)
  reject(fork + enabled + enabled, /Check UI design/)
  for (const prefix of ['-\t', '+\t', ' \t* \t ']) {
    reject(fork + enabled + prefix + '**UI design:** amcore', /Check UI design/)
    reject(fork + prefix + '**UI design:** impeccable', /Check UI design/)
  }
})

test('reject missing, altered and linked instructions before unpacking', (t) => {
  const { kit, reject } = fixture(t)
  const archive = join(kit, 'universal.zip')
  reject(fork + enabled, /ENOENT/)
  writeFileSync(archive, 'invalid')
  reject(fork + enabled, /SHA-256 mismatch: universal.zip/)
  rmSync(archive)
  symlinkSync('missing', archive)
  reject(fork + enabled, /Expected a regular file/)
})
