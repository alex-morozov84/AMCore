import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { assertCompleteProfile } from '../stand/test-inventory.mjs'
import { checkCases, checkOwners } from './fork-update-browser.mjs'
import { compareEntries, config, git } from './fork-update-tree.mjs'

test('both parents, one parent, losses, agreed removals and competing edits', () => {
  function results(values, key = 'package.json dependencies library') {
    const reports = []
    const inputs = values.map((value) => ({ entries: new Map(value ? [[key, value]] : []) }))
    compareEntries(inputs, (level, message) => {
      assert(message.includes(key))
      assert(!message.includes('private.invalid'))
      reports.push(level)
    })
    return reports
  }
  assert.deepEqual(results(['a', 'a', 'a', null]), [2])
  assert.deepEqual(results(['a', 'b', 'b', 'b']), [])
  assert.deepEqual(results([null, 'a', null, null]), [2])
  assert.deepEqual(results(['a', 'a', null, null]), [])
  assert.deepEqual(results(['a', null, 'a', null]), [])
  assert.deepEqual(results(['a', 'b', 'a', 'a']), [1])
  assert.deepEqual(results(['a', 'a', 'b', 'a']), [1])
  assert.deepEqual(results([null, null, null, 'https://private.invalid']), [1])
  for (const result of ['b', 'c']) {
    assert.deepEqual(results(['a', 'b', 'c', result]), [1])
    assert.deepEqual(results(['a', 'b', 'c', result], '/page.tsx'), [1])
  }
  assert.deepEqual(results(['a', null, 'b', null], '/route.ts'), [1])
})

const item = (caseId, skipReason, file = 'e2e/real-stack/a.spec.ts') => ({
  caseId,
  file,
  skipReason,
  expectedStatus: skipReason ? 'skipped' : 'passed',
})

test('staff profiles require the declared files and every selected test', () => {
  const plan = { lane: 'staff', fixture: 'staff', files: ['a.spec.ts'] }
  const profile = (reason) => [{ ...item('a', reason, 'e2e/staff/a.spec.ts'), id: 'a' }]
  const tests = profile()
  assertCompleteProfile(tests, tests, plan)
  const skipped = profile('requires:disabled-console')
  assert.throws(() => assertCompleteProfile(skipped, skipped, plan), /Skipped case/)
  assert.throws(() => assertCompleteProfile(tests, skipped, plan), /Incomplete/)
  plan.files.push('absent.spec.ts')
  assert.throws(() => assertCompleteProfile(tests, tests, plan), /lost or added/)
})

test('a known case cannot acquire a foreign fixture or silently close a group', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'fork-cases-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const real = 'apps/web/e2e/real-stack'
  for (const dir of [real, config, 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  const settings = { version: 1, mode: 'path', alias: 'admin' }
  const write = (path, data) => writeFileSync(join(root, path), data)
  write(`${config}/admin-console.json`, JSON.stringify(settings))
  write('scripts/product-admin-e2e-plan.mjs', 'export const productAdminE2ePlans={}')
  const lane = 'configured-standard'
  const overview = 'e2e/real-stack/admin-overview.spec.ts'
  const summary = item('summary', 'requires:console-summary', overview)
  const baseline = {
    run: 'run',
    source: 'source',
    attempt: '1',
    settings: { 'admin-console': settings, locales: { enabled: ['en'] } },
    lanes: {
      [lane]: [item('a'), summary, item('b', 'requires:disabled-console')],
      'configured-mocked': [item('m')],
    },
  }
  const head = globalThis.structuredClone(baseline)
  const reports = []
  const report = (level, message) => reports.push([level, message])
  const check = async () => {
    await checkCases(root, root, 'source', baseline, head, [], report)
    return reports.splice(0)
  }
  head.lanes[lane].push(item('new'))
  assert.deepEqual(await check(), [])
  head.lanes[lane][2].skipReason = 'requires:multiple-locales'
  assert.match((await check())[0]?.[1] ?? '', /Check skip/)
  head.lanes[lane][2].skipReason = 'requires:console-summary'
  assert.match((await check()).find(([level]) => level === 2)[1], /Unassigned/)
  head.lanes[lane][2] = item('b', 'requires:disabled-console')
  baseline.lanes.staff = [item('old')]
  const source = { lane: 'staff', id: 'old' }
  head.replacements = [{ source, successors: [{ lane, id: 'new' }], guarantees: 'same action' }]
  assert.deepEqual(await check(), [[1, 'Check removed or changed browser group staff']])
  head.lanes[lane].pop()
  assert.match((await check()).at(-1)[1], /Missing browser replacement successor/)
  const file = 'apps/web/e2e/unknown/new.spec.ts'
  const empty = { files: new Map(), mode: 'heavy-off' }
  const spec = (path, blob = '100644 blob') => ({ ...empty, files: new Map([[path, blob]]) })
  const run = (r, base = empty, release = spec(file)) =>
    checkOwners([base, base, release, r], root, git('.', 'rev-parse', 'HEAD'), report)
  run(empty)
  assert.match(reports[0][1], /no runtime/)
  assert.deepEqual(reports.pop(), [2, `Missing incoming spec ${file}`])
  const moved = `${real}/a.spec.ts`
  const copy = spec(moved)
  write(moved, '')
  assert.deepEqual(run(copy), [moved])
  assert.equal(reports.pop()[0], 1)
  run(copy, copy)
  assert.equal(reports.pop()[0], 2)
  run(empty, spec(file, '100644 old'))
  assert.equal(reports.pop()[0], 1)
  for (const product of [copy, empty]) {
    run(copy, product, spec(moved, '100644 incoming'))
    assert.deepEqual(reports.pop(), [1, `Check release cases in ${moved}`])
  }
  mkdirSync(join(root, 'apps/web/e2e/unknown'))
  write(file, '')
  run(spec(file))
  assert.equal(reports.at(-1)[0], 2)
  assert.match(reports.pop()[1], /No configured/)
})
