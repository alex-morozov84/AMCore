import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { assertCompleteProfile } from '../stand/test-inventory.mjs'
import { checkCases, checkOwners } from './fork-update-browser.mjs'
import { compareAccess, compareEntries, config, git } from './fork-update-tree.mjs'

test('access restrictions survive an update even if the product tests were also replaced', () => {
  const open = { mode: 'configurable' }
  const closed = { mode: 'closed', reason: 'by invitation' }
  const base = { staff: 'old', access: { signup: open, organizationCreation: open } }
  const upstream = { ...base, staff: 'new' }
  const product = { staff: 'own', access: { signup: closed, organizationCreation: closed } }
  function levels(result, previous = product, ancestor = base, release = upstream) {
    const reports = []
    compareAccess([ancestor, previous, release, result], (level) => reports.push(level))
    return reports
  }
  assert.deepEqual(levels(product), [])
  assert.deepEqual(levels(upstream, {}), [1])
  assert.deepEqual(levels(upstream, {}, {}), [1])
  assert.deepEqual(levels(product, {}, {}), [1])
  assert.deepEqual(levels({}, {}, {}, {}), [])
  assert.deepEqual(levels({}, {}, {}), [2, 2])
  assert.deepEqual(levels(product, { staff: product.staff }), [1])
  assert.deepEqual(levels(product, { access: product.access }), [1])
  assert.deepEqual(levels(product, { staff: 'custom' }), [1, 1])
  assert.deepEqual(levels(upstream, { access: product.access }).sort(), [1, 2, 2])
  assert.deepEqual(levels(upstream, base), [1])
  assert.deepEqual(levels({ ...product, staff: 'adapted' }), [1])
  for (const { staff } of [base, upstream]) assert.deepEqual(levels({ ...product, staff }), [2])
  for (const key of ['signup', 'organizationCreation'])
    assert.deepEqual(levels({ ...product, access: { ...product.access, [key]: open } }), [2])
  assert.deepEqual(levels(upstream), [2, 2, 2])
  assert.deepEqual(levels({}), [2, 2])
  assert.throws(() => levels({ ...product, access: {} }), /Invalid/)
})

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

function browserPlan(t) {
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
  const check = async (selection = { required: [], links: new Map() }) => {
    await checkCases(root, root, 'source', baseline, head, selection, report)
    return reports.splice(0)
  }
  return { root, real, write, lane, baseline, head, reports, report, check }
}

test('a known case cannot acquire a foreign fixture or silently close a group', async (t) => {
  const { lane, baseline, head, check } = browserPlan(t)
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
})

test('incoming specs need an executor and review of divergent content and moves', (t) => {
  const { root, real, write, reports, report } = browserPlan(t)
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
  assert.deepEqual(run(copy).required, [moved])
  assert.equal(reports.pop()[0], 1)
  run(copy, copy)
  assert.equal(reports.pop()[0], 2)
  run(empty, spec(file, '100644 old'))
  assert.equal(reports.pop()[0], 1)
  for (const product of [copy, empty]) {
    run(copy, product, spec(moved, '100644 incoming'))
    assert.deepEqual(reports.pop(), [1, `Check release cases in ${moved}`])
  }
  const second = `${real}/b.spec.ts`
  write(second, '')
  reports.length = 0
  run({ ...copy, files: new Map([...copy.files, [second, '100644 edited']]) }, empty, {
    ...copy,
    files: new Map([
      [moved, '100644 incoming'],
      [second, '100644 incoming'],
    ]),
  })
  assert.deepEqual(reports, [
    [1, 'heavy-off has no runtime proof. Run browser checks.'],
    [1, `Check release cases in ${moved}`],
    [1, `Check release cases in ${second}`],
  ])
  mkdirSync(join(root, 'apps/web/e2e/unknown'))
  write(file, '')
  run(spec(file))
  assert.equal(reports.at(-1)[0], 2)
  assert.match(reports.pop()[1], /No configured/)
})

test('a new release spec can only point to a newly selected product case for review', async (t) => {
  const { root, real, write, lane, baseline, head, report, check } = browserPlan(t)
  const file = 'apps/web/e2e/setup/first.spec.ts'
  const path = `${real}/a.spec.ts`
  const link = `--adapt=${file}=welcome`
  const old = { files: new Map(), mode: 'normal' }
  const release = { files: new Map([[file, '100644 new']]) }
  const result = { files: new Map([[path, '100644 changed']]) }
  write(path, '')
  const plan = (...args) => checkOwners([old, old, release, result], root, 'base', report, args)
  const selection = plan(link)
  const successor = { ...item('first'), stableId: 'welcome' }
  head.lanes[lane].push(successor)
  assert.deepEqual(await check(selection), [[1, `Verify ${file} → ${path} case-id:welcome`]])
  assert.throws(() => plan(link, link))
  assert.throws(() => plan('--adapt=other=welcome'))
  old.files.set(file, '100644 old')
  assert.throws(() => plan(link))
  old.files.clear()
  const rejects = async () => assert.equal((await check(selection)).at(-1)[0], 2)
  baseline.lanes[lane].push({
    ...item('earlier', 'requires:disabled-console'),
    stableId: 'welcome',
  })
  await rejects()
  baseline.lanes[lane].pop()
  successor.caseId = 'b'
  await rejects()
  successor.caseId = 'first'
  successor.expectedStatus = 'skipped'
  successor.skipReason = 'requires:disabled-console'
  await rejects()
  head.lanes[lane].pop()
  await rejects()
  head.lanes[lane].push({ ...item('first'), stableId: 'welcome' })
  head.lanes[lane].shift()
  await rejects()
})
