import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const url = 'https://github.com/alex-morozov84/AMCore'
const script = join(import.meta.dirname, 'release.mjs')
const tag = 'v0.10.0'
const date = '2026-12-29'
const prepare = ['prepare', '0.10.0', date, '--write']

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'release-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cwd = join(dir, 'work')
  mkdirSync(cwd)
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: 'file',
  }
  const options = { cwd, env, encoding: 'utf8' }
  const git = (...args) => execFileSync('git', args, options).trimEnd()
  const put = (file, text) => writeFileSync(join(cwd, file), text)
  const read = (file) => readFileSync(join(cwd, file), 'utf8')
  git('init', '-q', '--bare', '../origin')
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  git('remote', 'add', 'origin', join(dir, 'origin'))
  put('PROJECT_CONTEXT.md', '- **Mode:** `upstream-starter`\n')
  put('package.json', '{\n  "version": "0.9.9"\n}\n')
  put(
    'CHANGELOG.md',
    '## [Unreleased]\n\n## [0.9.9] - 2026-12-01\n\n[Unreleased]: ' +
      url +
      '/compare/v0.9.9...HEAD\n'
  )
  git('add', '.')
  git('commit', '-qm', 'initial')
  git('tag', '-a', 'v0.9.9', '-m', 'previous')
  put(
    'CHANGELOG.md',
    read('CHANGELOG.md').replace('## [0.9.9]', '### Added\n\n- Feature\n\n## [0.9.9]')
  )
  git('commit', '-qam', 'feature')
  git('push', '-q', 'origin', 'main', 'refs/tags/v0.9.9')
  git('switch', '-qc', 'chore/release-' + tag)
  // Only the reported identity is simulated. All Git operations use a real local remote.
  writeFileSync(
    join(dir, 'git'),
    '#!/bin/sh\nif [ "$1 $2" = "remote get-url" ]; then echo "' +
      url +
      '"; exit; fi\nPATH="$REAL_PATH" exec git "$@"\n',
    { mode: 0o755 }
  )
  const run = (args, input, success = true) => {
    const result = spawnSync(process.execPath, [script, ...args], {
      ...options,
      input,
      env: { ...env, REAL_PATH: env.PATH, PATH: dir + ':' + env.PATH },
    })
    assert.equal(result.status, success ? 0 : 1, result.stderr)
    return success ? result.stdout : result.stderr
  }
  return { git, put, read, run, notes: join(dir, 'notes.md') }
}

test('preview and resume only the intended changes, without overwriting local work', (t) => {
  const { git, put, read, run } = fixture(t)
  assert.match(run(prepare.slice(0, 3)), /Feature/)
  assert.equal(git('status', '--porcelain'), '')
  const original = read('CHANGELOG.md')
  put('CHANGELOG.md', original + 'edit')
  assert.match(run(prepare, undefined, false), /Review local edits/)
  assert.equal(read('CHANGELOG.md'), original + 'edit')
  assert.equal(JSON.parse(read('package.json')).version, '0.9.9')
  put('CHANGELOG.md', original)
  run(prepare)
  const updated = read('CHANGELOG.md')
  assert(
    updated.includes('## [Unreleased]\n\n## [0.10.0] - ' + date + '\n\n### Added\n\n- Feature')
  )
  assert(updated.includes('v0.9.9...v0.10.0'))
  assert(updated.includes('v0.10.0...HEAD'))
  put('CHANGELOG.md', original)
  run(prepare)
  run(prepare)
  assert.equal(read('CHANGELOG.md'), updated)
  assert.equal(JSON.parse(read('package.json')).version, '0.10.0')
})

test('reject invalid inputs, a product and a moved remote main before editing', (t) => {
  const { git, put, read, run } = fixture(t)
  const context = read('PROJECT_CONTEXT.md')
  put('PROJECT_CONTEXT.md', context.replace('upstream-starter', 'downstream-product'))
  assert.match(run(prepare, undefined, false), /upstream-starter/)
  put('PROJECT_CONTEXT.md', context)
  assert.match(run(['prepare', '0.10.0', '2026-02-29', '--write'], undefined, false), /2026-03-01/)
  git('--git-dir=../origin', 'update-ref', 'refs/heads/main', git('rev-parse', 'HEAD^'))
  assert.match(run(prepare, undefined, false), /refs\/heads\/main/)
  assert.equal(git('status', '--porcelain'), '')
})

test('recover after tag push and verify the exact public release without rewriting notes', (t) => {
  const { git, run, notes } = fixture(t)
  run(prepare)
  git('commit', '-qam', 'chore: release ' + tag)
  const sha = git('rev-parse', 'HEAD')
  const draft = '# AMCore ' + tag + ' · Try the feature\n\nKeep this edit.'
  writeFileSync(notes, draft)
  const preview = run(['render', notes])
  const final = run(['render', notes, sha])
  assert.equal(
    final,
    preview.replace('<merge SHA>', '[`' + sha + '`](' + url + '/commit/' + sha + ')')
  )
  const [name, body] = final.split(/\n\n(.*)/s)
  assert(body.includes('CHANGELOG.md#0100---' + date))
  git('config', 'push.followTags', 'true')
  git('tag', '-a', 'unrelated', '-m', 'other')
  git('tag', '-a', tag, sha, '-m', tag)
  const ref = 'refs/tags/' + tag
  const id = git('rev-parse', ref)
  const check = ['tag', notes, sha, id]
  run(check, undefined, false)
  git('push', '-q', '--no-follow-tags', 'origin', ref + ':' + ref)
  assert.equal(git('ls-remote', 'origin', 'refs/tags/unrelated'), '')
  run(check)
  run(['tag', notes, sha, sha], undefined, false)
  const release = {
    name,
    body,
    tag_name: tag,
    html_url: url + '/releases/tag/' + tag,
    draft: false,
    prerelease: false,
  }
  const verify = ['verify', notes, sha, id]
  for (const bad of [
    { draft: true },
    { body: 'changed' },
    { name: 'wrong' },
    { tag_name: 'other' },
  ])
    run(verify, JSON.stringify({ ...release, ...bad }), false)
  for (let i = 0; i < 2; i++)
    assert.equal(run(verify, JSON.stringify(release)).trim(), release.html_url)
  assert.equal(readFileSync(notes, 'utf8'), draft)
  assert.equal(git('status', '--porcelain'), '')
})

test('reject ambiguous journal entries and duplicate comparison links', (t) => {
  const { git, put, read, run } = fixture(t)
  const original = read('CHANGELOG.md')
  const link = original.split('\n').at(-2)
  for (const invalid of [
    original.replace('- Feature', ''),
    original + link + '\n',
    original.replace('v0.9.9...', 'v0.9.8...'),
    original.replace('## [Unreleased]', '## [Unreleased]\n\n## [Unreleased]'),
  ]) {
    put('CHANGELOG.md', invalid)
    git('commit', '-qam', 'invalid journal')
    git('push', '-q', 'origin', 'HEAD:refs/heads/main')
    run(prepare, undefined, false)
    assert.equal(git('status', '--porcelain'), '')
  }
})
