import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { config, git } from './lib/fork-update-tree.mjs'

const collector = `
import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { sourceSettings } from './stand/settings-policy.mjs'
import { git } from './lib/fork-update-tree.mjs'
const [file,flag] = process.argv.slice(2)
if (!process.argv.includes('--check-update') || process.env.FAULT === 'reject') process.exit(1)
if (process.env.FAULT === 'no-output') process.exit(0)
if (process.env.FAULT === 'edit' && flag !== '--pr-base') writeFileSync('package.json', '{}')
const test = {caseId:'one',file:'e2e/real-stack/a.spec.ts',expectedStatus:'passed'}
writeFileSync(file, JSON.stringify({
  source: git('.', 'rev-parse', 'HEAD'), run: 'local-'+randomUUID(), attempt: '1',
  settings: await sourceSettings('.'),
  lanes: {'configured-standard':[test], 'configured-mocked':[test]}
}), {flag:'wx'})
`

function setup(t, { introduceAccess = false } = {}) {
  const temp = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'fork-check-')))
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }))
  const [g, a, c] = ['product', 'base', 'candidate'].map((name) => join(temp, name))
  const run = (...args) => git(g, ...args)
  const put = (path, text) => {
    fs.mkdirSync(dirname(join(g, path)), { recursive: true })
    fs.writeFileSync(join(g, path), text)
  }
  fs.mkdirSync(g)
  run('init', '-q', '-b', 'main')
  run('config', 'user.email', 'test@example.invalid')
  run('config', 'user.name', 'Test')
  run('config', 'commit.gpgsign', 'false')
  const commit = () => {
    run('add', '-A')
    run('commit', '-qm', 'test: fixture')
    return run('rev-parse', 'HEAD')
  }
  put('.gitignore', 'node_modules/\n*.ignored\n')
  put('PROJECT_CONTEXT.md', '- **Mode:** `upstream-starter`')
  put('package.json', '{}')
  put('apps/web/e2e/real-stack/a.spec.ts', '')
  put(`${config}/locales.json`, '{"version":1,"enabled":["en"],"default":"en"}')
  const consolePath = `${config}/admin-console.json`
  const placement = (alias, mode = 'path') => JSON.stringify({ version: 1, alias, mode })
  put(consolePath, placement('admin', introduceAccess ? 'disabled' : 'path'))
  put(`${config}/product-admin.json`, placement('manage'))
  for (const file of ['pnpm-workspace.yaml', 'packages/shared/src/constants/locales.ts'])
    fs.cpSync(file, join(g, file))
  commit()
  run('branch', 'product')
  const directory = 'apps/web/src/app/[locale]/(product-admin)'
  put(`${directory}/manage/page.tsx`, 'incoming')
  if (introduceAccess) {
    const path = `${config}/product-access.json`
    put(path, fs.readFileSync(path))
    put('apps/api/src/product/staff-admission.ts', 'export const mode = "authenticated"')
  }
  put(consolePath, placement('admin', 'disabled'))
  for (const name of [
    'check-fork-update',
    'e2e-ci-plan',
    'stand/settings-policy',
    'stand/browser-case-evidence',
    'lib/ci-policy',
    'lib/ci-selection',
    'lib/product-admin-placement',
    'lib/settings-files',
    'lib/shared-settings-fresh',
    'lib/inherited-browser-changes',
    'lib/configured-browser-cases',
    'lib/browser-case-replacements',
    'lib/fork-update-browser',
    'lib/fork-update-tree',
  ]) {
    const file = `scripts/${name}.mjs`
    put(file, fs.readFileSync(file))
  }
  put('scripts/collect-browser-cases.mjs', collector)
  const release = commit()
  run('switch', '--quiet', 'product')
  put('PROJECT_CONTEXT.md', '- **Mode:** `downstream-product`')
  if (!introduceAccess) put(`${config}/product-admin.json`, placement('desk'))
  put('package.json', '{"dependencies":{"library":"1"}}')
  put('scripts/product-admin-e2e-plan.mjs', fs.readFileSync('scripts/product-admin-e2e-plan.mjs'))
  const product = commit()
  for (const path of [a, c]) run('worktree', 'add', '-q', '--detach', path, product)
  run('merge', '--quiet', '--no-ff', '--no-commit', release)
  fs.mkdirSync(join(c, 'node_modules'))
  fs.symlinkSync(resolve('node_modules/yaml'), join(c, 'node_modules/yaml'), 'dir')
  const project = () => {
    run('add', '-A')
    const result = run('write-tree')
    git(c, 'restore', '--source=' + result, '--staged', '--worktree', '--', '.')
    return result
  }
  const check = (result, fault = '', path = a) => {
    const args = [join(c, 'scripts/check-fork-update.mjs'), product, release, result, path]
    const state = () => [run('show-ref'), run('status', '--porcelain'), run('ls-files', '-s')]
    const before = state()
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, FAULT: fault, TMPDIR: temp }
    const outcome = spawnSync(process.execPath, args, { cwd: g, encoding: 'utf8', env })
    assert.deepEqual(state(), before)
    return outcome
  }
  return { a, c, g, run, put, project, check, consolePath, directory, commit }
}

test('bind fresh collections to a resolved merge and its exact two-parent commit', (t) => {
  const { a, c, g, put, project, check, consolePath, directory, commit } = setup(t)
  const initial = project()
  const incomplete = check(initial)
  assert.equal(incomplete.status, 3)
  assert.match(incomplete.stdout, /comparison incomplete/)
  assert.doesNotMatch(incomplete.stdout, /Reviewed:/)
  git(a, 'restore', '--source=' + initial, '--staged', '--worktree', '--', consolePath)
  const loss = check(initial)
  assert.equal(loss.status, 2, loss.stderr)
  assert.match(loss.stderr, /Missing \/page.tsx/)
  fs.renameSync(join(g, directory, 'manage'), join(g, directory, 'desk'))
  const tree = project()
  const valid = check(tree)
  assert.equal(valid.status, 0, valid.stderr)
  assert.match(valid.stdout, /Reviewed: 0\/0/)
  assert.equal(check(tree, '', c).status, 3)
  const extra = join(a, 'scripts', 'stray.ignored')
  fs.writeFileSync(extra, '')
  assert.equal(check(tree).status, 3)
  fs.rmSync(extra)
  for (const fault of ['no-output', 'reject', 'edit']) assert.equal(check(tree, fault).status, 3)
  put('package.json', '{')
  assert.equal(check(project()).status, 3)
  git(g, 'restore', '--source=HEAD', '--staged', '--worktree', '--', 'package.json')
  assert.equal(project(), tree)
  commit()
  const saved = check(tree)
  assert.equal(saved.status, 0, saved.stderr)
  put('package.json', '{}')
  commit()
  assert.equal(check(project()).status, 3)
})

test('review access on a conflict-free first merge even when all release defaults survive', (t) => {
  const { run, project, check } = setup(t, { introduceAccess: true })
  assert.equal(run('ls-files', '-u'), '')
  const tree = run('write-tree')
  assert.equal(project(), tree)
  const result = check(tree)
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /Review .*signup.*organizationCreation.*staff/)
  assert.equal(result.stderr.match(/Review /g)?.length, 1)
  assert.ok(
    result.stdout.includes(
      `P=${run('rev-parse', 'HEAD')} U=${run('rev-parse', 'MERGE_HEAD')} R=${tree}`
    )
  )
  assert.match(result.stdout, /Reviewed: 0\/1/)
  assert.match(result.stdout, /^- \[ \] 1\. .*signup.*organizationCreation.*staff/m)
})
