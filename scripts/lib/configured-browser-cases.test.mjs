import assert from 'node:assert/strict'
import { test } from 'node:test'
import { configuredBrowserCases, requireConfiguredBaseCases } from './configured-browser-cases.mjs'
import { caseDigest, proveBrowserCases } from '../stand/browser-case-evidence.mjs'
import { auditPlan } from './lighthouse-plan.mjs'
import { validateEnvelopes } from './lighthouse-ci-evidence.mjs'
import { configuredLanes } from '../e2e-ci-plan.mjs'

const identity = { run: '420', attempt: '1', source: 'a'.repeat(40) }
const baseIdentity = { ...identity, source: 'b'.repeat(40) }
const standard = 'configured-standard'
const current = (caseId, expectedStatus = 'passed', skipReason) => ({
  caseId,
  expectedStatus,
  skipReason,
  file: 'e2e/real-stack/example.spec.ts',
  title: caseId,
})
const collection = (source, cases, enabled = ['ru']) => ({
  ...source,
  settings: { locales: { enabled }, 'admin-console': { mode: 'disabled' } },
  lanes: Object.fromEntries(
    configuredLanes(process.cwd()).map((lane) => [
      lane,
      lane === standard ? cases : [current(lane)],
    ])
  ),
})

test('base applies settings, new cases join discovery, and unproved skips fail closed', () => {
  const baseline = collection(baseIdentity, [
    current('retained'),
    current('inapplicable', 'skipped', 'requires:multiple-locales'),
  ])
  const selected = collection(identity, [
    current('retained'),
    current('inapplicable', 'skipped', 'requires:multiple-locales'),
    current('new'),
  ])
  assert.doesNotThrow(() => requireConfiguredBaseCases(baseIdentity, baseline, selected))
  assert.throws(
    () =>
      requireConfiguredBaseCases(baseIdentity, baseline, collection(identity, [current('new')])),
    /Missing mandatory/
  )
  assert.throws(
    () =>
      requireConfiguredBaseCases(
        baseIdentity,
        baseline,
        collection(identity, [current('retained', 'skipped', 'reason')])
      ),
    /Missing mandatory/
  )
  assert.throws(
    () =>
      requireConfiguredBaseCases(
        baseIdentity,
        baseline,
        collection(identity, [current('retained'), current('new', 'skipped')])
      ),
    /no verified prerequisite/
  )
  assert.doesNotThrow(() =>
    requireConfiguredBaseCases(
      baseIdentity,
      baseline,
      collection(identity, [
        current('retained'),
        current('new', 'skipped', 'requires:multiple-locales'),
      ])
    )
  )
  for (const reason of ['any prose', 'requires:closed-signup-oauth', 'requires:disabled-console']) {
    assert.throws(
      () =>
        requireConfiguredBaseCases(
          baseIdentity,
          baseline,
          collection(identity, [current('retained'), current('new', 'skipped', reason)])
        ),
      /no verified prerequisite/
    )
  }
  const bilingual = (source, cases) => collection(source, cases, ['en', 'ru'])
  assert.throws(
    () =>
      requireConfiguredBaseCases(
        baseIdentity,
        bilingual(baseIdentity, [current('retained')]),
        bilingual(identity, [
          current('retained'),
          current('new', 'skipped', 'requires:multiple-locales'),
        ])
      ),
    /no verified prerequisite/
  )
  const plan = configuredBrowserCases(process.cwd(), identity, selected)
  const result = (id, status = 'passed') => ({
    id,
    expectedStatus: 'passed',
    results: [{ status }],
  })
  assert.equal(
    proveBrowserCases([result('new'), result('retained')], plan[standard]),
    plan[standard]
  )
  assert.throws(
    () => proveBrowserCases([result('retained')], plan[standard]),
    /Missing or unexpected/
  )
  assert.throws(
    () => proveBrowserCases([result('retained'), result('new', 'skipped')], plan[standard]),
    /did not run/
  )
  assert.throws(
    () => proveBrowserCases([result('retained'), result('new', 'failed')], plan[standard]),
    /did not run/
  )
  const audit = auditPlan(process.cwd(), identity, { configured: true, configuredCases: plan })
  const envelopes = Object.entries(audit.assignments).map(([lane, ids]) => ({
    ...identity,
    lane,
    plan: audit.digest,
    expected: ids,
    observed: ids,
    outcomes: {
      setup: 'passed',
      test: 'passed',
      termination: 'passed',
      cleanup: 'passed',
      originalUpload: 'passed',
      audit: ids.length ? 'passed' : 'not_applicable',
      export: ids.length ? 'passed' : 'not_applicable',
      view: ids.length ? 'passed' : 'not_applicable',
      upload: ids.length ? 'passed' : 'not_applicable',
    },
    ...(ids.length
      ? {
          artifactId: '1',
          archiveHash: 'c'.repeat(64),
          manifestHash: 'd'.repeat(64),
          viewHash: 'e'.repeat(64),
        }
      : {}),
    browserEvidence: { ...identity, lane, plan: audit.digest, observed: plan[lane] },
  }))
  const status = { 'web-e2e-plan': { result: 'success' }, 'web-e2e-lanes': { result: 'success' } }
  assert.doesNotThrow(() => validateEnvelopes(audit, envelopes, status))
  envelopes[0].browserEvidence.attempt = '2'
  assert.throws(
    () => validateEnvelopes(audit, envelopes, status),
    /missing-or-foreign-browser-case-evidence/
  )
})

test('known fixture cases are retained even when the configured stand does not run them', () => {
  for (const reason of ['requires:console-summary', 'requires:closed-signup-oauth']) {
    const present = current('fixture-case', 'skipped', reason)
    const baseline = collection(baseIdentity, [present])
    assert.doesNotThrow(() =>
      requireConfiguredBaseCases(baseIdentity, baseline, collection(identity, [present]))
    )
    for (const cases of [[], [current('fixture-case', 'skipped', 'requires:multiple-locales')]]) {
      assert.throws(
        () => requireConfiguredBaseCases(baseIdentity, baseline, collection(identity, cases)),
        /Missing configured browser cases with a fixture prerequisite/
      )
    }
  }
})

test('a new fixture case requires its selected profile and owning file', () => {
  const reason = 'requires:closed-signup-oauth'
  const baseline = collection(baseIdentity, [current('retained')])
  const added = current('new-fixture-case', 'skipped', reason)
  const included = collection(identity, [current('retained'), added])
  const validate = (fixture) =>
    requireConfiguredBaseCases(baseIdentity, baseline, included, fixture)
  assert.throws(() => validate(undefined), /New browser skip has no verified prerequisite/)
  assert.throws(
    () => validate({ file: 'other.spec.ts', prerequisite: reason }),
    /New browser skip has no verified prerequisite/
  )
  assert.doesNotThrow(() => validate({ file: added.file, prerequisite: reason }))
})

test('fixed upstream lanes retain their cases independently of the configured lanes', () => {
  const base = collection(baseIdentity, [current('retained')])
  const head = collection(identity, [current('retained')])
  const host = [
    { ...current('isolated session'), id: 'isolated:host' },
    { ...current('MFA reentry'), id: 'reentry:host' },
  ]
  const check = (fixed) =>
    requireConfiguredBaseCases(
      baseIdentity,
      { ...base, fixed: { host } },
      { ...head, fixed },
      undefined,
      true
    )
  assert.doesNotThrow(() => check({ host }))
  assert.throws(() => check(undefined), /Missing fixed browser inventory/)
  assert.throws(() => check({ host: [host[1]] }), /isolated session/)
  assert.throws(
    () => check({ host: [{ ...host[0], expectedStatus: 'skipped' }, host[1]] }),
    /isolated session/
  )
})

test('password hint case IDs survive renames and still require exactly one runnable case', () => {
  const lane = 'configured-mocked'
  const file = 'e2e/mocked/login-validation.spec.ts'
  const baseline = collection(baseIdentity, [current('standard')], ['de', 'it'])
  const head = collection(identity, [current('standard')], ['de', 'it'])
  const scenarios = [
    ['registration hint is localized in Russian', 'registration-password-hint'],
    ['reset hint is localized in Russian and absent without a token', 'reset-password-hint'],
  ]
  baseline.lanes[lane] = scenarios.map(([title]) => ({ ...current(title), file }))
  const renamed = scenarios.map(([, stableId]) => ({
    ...current(`new title for ${stableId}`),
    file,
    stableId,
  }))
  const verify = (cases, base = baseline) =>
    requireConfiguredBaseCases(baseIdentity, base, {
      ...head,
      lanes: { ...head.lanes, [lane]: cases },
    })

  assert.doesNotThrow(() => verify(renamed))
  const annotatedBase = {
    ...baseline,
    lanes: { ...baseline.lanes, [lane]: renamed },
  }
  assert.doesNotThrow(() =>
    verify(
      renamed.map((item) => ({ ...item, caseId: `renamed-${item.caseId}` })),
      annotatedBase
    )
  )
  for (const item of renamed) {
    const others = renamed.filter((other) => other !== item)
    assert.throws(() => verify(others), /Missing mandatory configured browser cases/)
    const skipped = { ...item, expectedStatus: 'skipped' }
    assert.throws(() => verify([...others, skipped]), /Missing mandatory configured browser cases/)
    assert.throws(() => verify([...renamed, skipped]), /Duplicate stable browser case IDs/)
  }
})

test('a split replacement requires both collected cases on this PR and the next', () => {
  const special = 'portal-invitation'
  const source = { lane: standard, id: 'old' }
  const successors = [
    { lane: standard, id: 'login-logout' },
    { lane: special, id: 'invited-signup' },
  ]
  const replacements = [{ source, successors, guarantees: 'Registration, login and logout' }]
  const before = collection(baseIdentity, [current('old'), current('sessions')])
  const candidate = {
    ...collection(identity, [current('login-logout'), current('sessions')]),
    replacements,
  }
  candidate.lanes[special] = [current('invited-signup'), current('another-special-test')]
  assert.doesNotThrow(() => requireConfiguredBaseCases(baseIdentity, before, candidate))
  const nextBase = { ...candidate, ...baseIdentity }
  const copyCandidate = () => JSON.parse(JSON.stringify(candidate))
  assert.doesNotThrow(() => requireConfiguredBaseCases(baseIdentity, nextBase, candidate))

  for (const { lane, id } of successors) {
    const ids = candidate.lanes[lane].map(({ caseId }) => caseId)
    const report = (status) =>
      ids.map((caseId) => ({
        id: caseId,
        expectedStatus: 'passed',
        results: [{ status: caseId === id ? status : 'passed' }],
      }))
    const expected = caseDigest(ids)
    assert.equal(proveBrowserCases(report('passed'), expected), expected)
    for (const status of ['skipped', 'failed']) {
      assert.throws(() => proveBrowserCases(report(status), expected), /did not run/)
    }
    const missing = copyCandidate()
    missing.lanes[lane] = missing.lanes[lane].filter(({ caseId }) => caseId !== id)
    for (const baseline of [before, nextBase]) {
      assert.throws(
        () => requireConfiguredBaseCases(baseIdentity, baseline, missing),
        /Missing browser replacement successor/
      )
    }
  }
  const removed = copyCandidate()
  delete removed.replacements
  delete removed.lanes[special]
  assert.throws(
    () => requireConfiguredBaseCases(baseIdentity, nextBase, removed),
    /Changed accepted browser replacement/
  )
  const renamed = copyCandidate()
  renamed.lanes[standard][0] = current('member-login-logout')
  renamed.replacements.push({
    source: successors[0],
    successors: [{ lane: standard, id: 'member-login-logout' }],
    guarantees: 'Login and logout on the current portal',
  })
  assert.doesNotThrow(() => requireConfiguredBaseCases(baseIdentity, nextBase, renamed))
  assert.doesNotThrow(() =>
    requireConfiguredBaseCases(baseIdentity, { ...renamed, ...baseIdentity }, renamed)
  )
})
