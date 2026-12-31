import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { compareAccess, compareEntries, config, git, snapshot } from './lib/fork-update-tree.mjs'
import { checkCases, checkOwners } from './lib/fork-update-browser.mjs'
import { sourceSettings } from './stand/settings-policy.mjs'

const [product, release, result, base, ...args] = process.argv.slice(2)
const root = process.cwd()
const candidate = resolve(import.meta.dirname, '..')
const settings = ['locales', 'admin-console', 'product-admin'].map((key) => `${config}/${key}.json`)

const reviews = []

function report(level, detail) {
  if (level === 1) reviews.push(detail)
  console.error(['', 'Review', 'Violation', 'Cannot compare'][level], detail)
  process.exitCode = Math.max(process.exitCode ?? 0, level)
}

function inputs() {
  assert(base, 'Supply product release tree /absolute/base')
  assert(isAbsolute(base), 'Use the absolute path to the projected product')
  assert.equal(git(root, 'rev-parse', '--is-shallow-repository'), 'false', 'Fetch full history')
  for (const [index, id] of [product, release, result].entries()) {
    assert.match(id, /^[0-9a-f]{40}$/)
    assert.equal(git(root, 'cat-file', '-t', id), index === 2 ? 'tree' : 'commit')
  }
  const ancestor = git(root, 'merge-base', '--all', product, release)
  assert.match(ancestor, /^[0-9a-f]{40}$/, 'Need exactly one common ancestor')
  assert.notEqual(ancestor, release, 'Release already integrated')
  const paths = [root, base, candidate]
  const common = realpathSync(git(root, 'rev-parse', '--git-common-dir'))
  assert.equal(new Set(paths.map((path) => realpathSync(path))).size, 3, 'Use separate worktrees')
  for (const path of paths) {
    assert.equal(git(path, 'rev-parse', '--show-toplevel'), realpathSync(path))
    const repo = git(path, 'rev-parse', '--path-format=absolute', '--git-common-dir')
    assert.equal(realpathSync(repo), common, `Foreign checkout ${path}`)
  }
  return ancestor
}

function verify() {
  const marker = git(root, 'rev-parse', '--git-path', 'MERGE_HEAD')
  if (existsSync(marker)) {
    assert.equal(git(root, 'rev-parse', 'HEAD'), product)
    assert.equal(readFileSync(marker, 'utf8').trim(), release)
  } else {
    const merge = git(root, 'show', '-s', '--format=%P %T', 'HEAD')
    assert.equal(merge, `${product} ${release} ${result}`, 'Wrong merge parents or tree')
  }
  for (const path of [root, base, candidate]) {
    const filters =
      path === root
        ? ['--exclude-standard']
        : ['--exclude=node_modules/', '--exclude=/packages/shared/dist/']
    assert.equal(
      git(path, 'ls-files', '--others', '-z', ...filters),
      '',
      `Untracked files in ${path}`
    )
    git(path, 'diff', '--quiet')
    if (path !== root) assert.equal(git(path, 'rev-parse', 'HEAD'), product)
    if (path !== base) git(path, 'diff', '--quiet', '--cached', result)
  }
  const sources = ['scripts', config, 'apps/web/e2e', 'apps/web/playwright*.ts']
  const extra = git(root, 'ls-files', '--others', '-z', '--exclude=node_modules/', '--', ...sources)
  assert.equal(extra, '', 'Unexpected product sources')
  const diff = git(base, 'diff', '--cached', '--no-renames', '--name-only', '-z', product)
  for (const file of diff.split('\0').filter(Boolean)) assert(settings.includes(file), file)
  git(base, 'diff', '--quiet', '--cached', result, '--', ...settings)
}

function collect(cwd, directory, expected) {
  const out = join(directory, cwd === base ? 'base' : 'candidate')
  const args = [join(candidate, 'scripts/collect-browser-cases.mjs'), out]
  if (cwd === base) args.push('--pr-base')
  try {
    execFileSync(process.execPath, [...args, '--check-update'], { cwd, stdio: 'inherit' })
  } finally {
    verify()
  }
  const data = JSON.parse(readFileSync(out, 'utf8'))
  assert.match(data.run, /^local-[a-f0-9-]{36}$/)
  assert.deepEqual(data.settings, expected)
  return data
}

try {
  const ci = /^(GITHUB_(SHA|RUN_ID|RUN_ATTEMPT)|CI_PLAN|AMCORE_CI_ROLE)$/
  assert(!Object.keys(process.env).some((key) => ci.test(key)), 'Run outside CI')
  const ancestor = inputs()
  verify()
  const trees = [ancestor, product, release, result].map((id, i) =>
    snapshot(id, i % 2 ? 'downstream-product' : 'upstream-starter')
  )
  compareAccess(trees, report)
  compareEntries(trees, report)
  const selection = checkOwners(trees, candidate, product, report, args)
  const expected = await sourceSettings(candidate)
  const temp = realpathSync(tmpdir())
  for (const path of [root, base, candidate])
    assert(!`${temp}/`.startsWith(`${realpathSync(path)}/`), 'Use external TMPDIR')
  const directory = mkdtempSync(join(temp, 'fork-update-'))
  try {
    const previous = collect(base, directory, expected)
    const current = collect(candidate, directory, expected)
    assert.notEqual(previous.run, current.run)
    await checkCases(base, candidate, product, previous, current, selection, report)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
  if (!process.exitCode)
    console.log('No discrepancies found. Review behavior and run product checks.')
} catch (error) {
  report(3, error instanceof SyntaxError ? 'Invalid JSON input' : error.message)
} finally {
  if (process.exitCode !== 3) {
    console.log(`\nReview checklist — P=${product} U=${release} R=${result}`)
    console.log(`Reviewed: 0/${reviews.length}`)
    for (const [index, detail] of reviews.entries()) {
      console.log(`- [ ] ${index + 1}. ${detail.replaceAll('\n', '\n  ')}`)
    }
  } else console.log('Review checklist unavailable: comparison incomplete.')
}
