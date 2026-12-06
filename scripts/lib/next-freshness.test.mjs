import assert from 'node:assert/strict'
import test from 'node:test'
import { nextFreshness } from './next-freshness.mjs'

const current = '16.4.5'
for (const latest of ['16.4.6', '16.5.0', '17.0.0']) {
  test(`Next report exposes ${latest}`, () => {
    const report = nextFreshness(() => ({ ok: true, out: JSON.stringify(latest) }), current).join(
      '\n'
    )
    assert.ok(report.includes(`| 16.4.5 | ${latest} | ${latest} | Different release available`))
    assert.doesNotMatch(report, /patch is retained|manually review/)
  })
}
test('unavailable registry is unknown, never up to date', () => {
  const report = nextFreshness(() => ({ ok: false }), current).join('\n')
  assert.match(report, /unavailable.*Unknown/)
  assert.doesNotMatch(report, /Matches registry/)
})

test('a newer major does not hide patch/minor releases in the current major', () => {
  const run = (_command, args) => ({
    ok: true,
    out: args[1] === 'next@latest' ? '"17.0.0"' : '["16.4.5", "16.5.0", "16.4.6"]',
  })
  assert.ok(nextFreshness(run, current).join('\n').includes('| 16.4.5 | 16.5.0 | 17.0.0 |'))
})
test('current release matches latest and missing lock entry stays unknown', () => {
  const run = () => ({ ok: true, out: '"16.4.5"' })
  assert.match(nextFreshness(run, current).join('\n'), /Matches registry latest/)
  assert.match(nextFreshness(run, undefined).join('\n'), /unknown.*Unknown/)
})
