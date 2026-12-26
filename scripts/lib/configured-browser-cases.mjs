import assert from 'node:assert/strict'
import { configuredLanes, consoleFixture } from '../e2e-ci-plan.mjs'
import { replacementSources } from './browser-case-replacements.mjs'
import { caseDigest } from '../stand/browser-case-evidence.mjs'

// Configured collections have no specialist fixture. A test can declare
// prerequisites of the selected settings, never a free-form waiver.
function knownInapplicability(reason, settings, existingFixtureCase = false) {
  switch (reason) {
    case 'requires:multiple-locales':
      return settings.locales.enabled.length === 1
    case 'requires:path-console':
      return settings['admin-console'].mode !== 'path'
    case 'requires:disabled-console':
      return settings['admin-console'].mode !== 'disabled'
    case 'requires:console-summary':
    case 'requires:closed-signup-oauth':
      return existingFixtureCase
    default:
      return false
  }
}

// Recognize the pre-annotation listings on older PR bases during migration.
const legacyStableIds = {
  'e2e/real-stack/t148-two-tabs.spec.ts': new Map([
    [
      'sign-in-again can renew credentials with a live session near the binding deadline',
      'sign-in-again-live-session',
    ],
  ]),
  'e2e/mocked/login-validation.spec.ts': new Map([
    ['registration hint is localized in Russian', 'registration-password-hint'],
    ['reset hint is localized in Russian and absent without a token', 'reset-password-hint'],
  ]),
  'e2e/mocked/locale-redirect.spec.ts': new Map([
    ['redirects "/" to "/en" for an English browser', 'locale-redirect-default-regional'],
    ['redirects "/" to "/ru" for a Russian browser', 'locale-redirect-alternate-regional'],
  ]),
  'e2e/mocked/accessibility.spec.ts': new Map([
    [
      'register page keeps one focused notice and has no axe violations after a created account (en, 1280px)',
      'registration-accessibility-desktop',
    ],
    [
      'register page keeps one focused notice and has no axe violations after a created account (ru, 360px)',
      'registration-accessibility-mobile',
    ],
  ]),
}

export function retainedCaseId(item, legacy = false) {
  const stableId =
    item.stableId ?? (legacy ? legacyStableIds[item.file]?.get(item.title) : undefined)
  return stableId ? `case-id:${stableId}` : item.caseId
}

function requireUniqueStableIds(lanes) {
  const ids = Object.values(lanes)
    .flat()
    .flatMap(({ stableId }) => (stableId ? [stableId] : []))
  assert.equal(new Set(ids).size, ids.length, 'Duplicate stable browser case IDs')
}

export function configuredBrowserCases(root, identity, collection) {
  const {
    lanes,
    settings,
    fixed: _fixed,
    replacements: _replacements,
    ...sourceIdentity
  } = collection
  assert.deepEqual(sourceIdentity, identity, 'Configured collection identity mismatch')
  const expected = configuredLanes(root)
  requireUniqueStableIds(lanes)
  assert.deepEqual(Object.keys(lanes), expected, 'Configured collection lanes mismatch')
  return Object.fromEntries(
    expected.map((lane) => {
      const tests = lanes[lane].filter(({ expectedStatus }) => expectedStatus !== 'skipped')
      const invalid = lanes[lane].filter(
        ({ expectedStatus, skipReason }) =>
          expectedStatus === 'skipped' && !knownInapplicability(skipReason, settings, true)
      )
      assert.deepEqual(
        invalid.map(({ file, title }) => `${file}: ${title}`),
        [],
        'Browser skip has no verified prerequisite'
      )
      assert.ok(tests.every(({ expectedStatus }) => expectedStatus === 'passed'))
      return [lane, caseDigest(tests.map(({ caseId }) => caseId))]
    })
  )
}

export function fixturePrerequisite({ expectedStatus, skipReason }) {
  return (
    expectedStatus === 'skipped' &&
    ['requires:console-summary', 'requires:closed-signup-oauth'].includes(skipReason)
  )
}

function requireRetainedFixtureCases(base, head, lane) {
  const current = new Map(head.map((item) => [item.caseId, item]))
  const missing = base.filter((item) => {
    const candidate = current.get(item.caseId)
    return (
      fixturePrerequisite(item) &&
      candidate?.expectedStatus !== 'passed' &&
      candidate?.skipReason !== item.skipReason
    )
  })
  assert.deepEqual(
    missing.map(({ file, title }) => `${lane}: ${file} — ${title}`),
    [],
    'Missing configured browser cases with a fixture prerequisite'
  )
}

export function isFixtureCase(item, fixture) {
  return (
    fixture &&
    item.expectedStatus === 'skipped' &&
    item.file === fixture.file &&
    item.skipReason === fixture.prerequisite
  )
}

function runnableIdentities(lanes, legacy = false) {
  return new Set(
    Object.entries(lanes).flatMap(([lane, cases]) =>
      cases
        .filter(({ expectedStatus }) => expectedStatus === 'passed')
        .map((item) => JSON.stringify([lane, retainedCaseId(item, legacy)]))
    )
  )
}

/** Preserve every applicable base case under the settings used for the PR. */
export function requireConfiguredBaseCases(
  identity,
  baseCollection,
  headCollection,
  fixture,
  upstream = false
) {
  const { lanes, settings, fixed, replacements = [], ...baseIdentity } = baseCollection
  assert.deepEqual(baseIdentity, identity, 'Configured base collection identity mismatch')
  assert.ok(settings && headCollection.settings, 'Missing projected browser settings')
  assert.deepEqual(
    settings,
    headCollection.settings,
    'Browser base projected under different settings'
  )
  if (upstream) {
    assert.equal(headCollection.replacements?.length ?? 0, 0, 'Browser replacements are for forks')
    requireFixedCases(fixed, headCollection.fixed)
  }
  assert.ok(lanes?.['configured-standard']?.length, 'Missing configured base cases')
  requireUniqueStableIds(headCollection.lanes)
  const replaced = replacementSources(
    runnableIdentities(lanes, true),
    runnableIdentities(headCollection.lanes),
    replacements,
    headCollection.replacements ?? []
  )
  for (const lane of new Set([...Object.keys(lanes), ...Object.keys(headCollection.lanes)])) {
    const cases = lanes[lane] ?? []
    const head = headCollection.lanes[lane] ?? []
    requireRetainedFixtureCases(cases, head, lane)
    const current = new Set(
      head
        .filter(({ expectedStatus }) => expectedStatus === 'passed')
        .map((item) => retainedCaseId(item))
    )
    const baseIds = new Set(cases.map((item) => retainedCaseId(item, true)))
    const invalidNew = head.filter(
      (item) =>
        item.expectedStatus === 'skipped' &&
        !baseIds.has(retainedCaseId(item)) &&
        !knownInapplicability(item.skipReason, settings) &&
        !isFixtureCase(item, fixture)
    )
    assert.deepEqual(
      invalidNew.map(({ file, title }) => `${file}: ${title}`),
      [],
      'New browser skip has no verified prerequisite'
    )
    const missing = cases
      .filter(
        (item) =>
          item.expectedStatus === 'passed' &&
          !current.has(retainedCaseId(item, true)) &&
          !replaced.has(JSON.stringify([lane, retainedCaseId(item, true)]))
      )
      .map((item) => `${lane}: ${item.file} — ${item.title} (${retainedCaseId(item, true)})`)
    assert.ok(
      missing.length === 0,
      `Missing mandatory configured browser cases:
${missing.join('\n')}`
    )
  }
}

export function configuredConsoleFixtureDigest(root, collection) {
  const fixture = consoleFixture(root)
  if (!fixture) return
  const lane = fixture.project === 'real-stack' ? 'configured-standard' : 'configured-console'
  return caseDigest(
    collection.lanes[lane]
      .filter((item) => isFixtureCase(item, fixture))
      .map(({ caseId }) => caseId)
  )
}

function requireFixedCases(base, head) {
  assert.ok(base?.host?.length && head?.host?.length, 'Missing fixed browser inventory')
  for (const [lane, cases] of Object.entries(base)) {
    assert.ok(cases.length && head[lane]?.length, `Missing fixed browser group: ${lane}`)
    const current = new Map(head[lane].map((item) => [item.id, item]))
    assert.equal(current.size, head[lane].length, `Duplicate fixed browser cases in ${lane}`)
    const missing = cases.filter((item) => {
      const retained = current.get(item.id)
      return (
        !retained ||
        (item.expectedStatus === 'passed' &&
          retained.expectedStatus !== 'passed' &&
          !declaresPreviouslySkippedHostFixture(lane, retained))
      )
    })
    assert.deepEqual(
      missing.map(({ file, title }) => `${file} — ${title}`),
      [],
      `Missing mandatory fixed browser cases in ${lane}`
    )
  }
}

// The original host test discovered as passed but skipped after an API signup-policy check.
function declaresPreviouslySkippedHostFixture(lane, item) {
  return (
    lane === 'host' &&
    item.file === 'e2e/console-real-stack/invitation-closed-signup.spec.ts' &&
    item.expectedStatus === 'skipped' &&
    item.skipReason === 'requires:closed-signup-oauth'
  )
}
