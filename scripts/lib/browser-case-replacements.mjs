import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function browserCaseReplacements(root) {
  const filename = join(root, 'apps/web/e2e/case-replacements.json')
  if (!existsSync(filename)) return []
  const entries = JSON.parse(readFileSync(filename, 'utf8'))
  assert.ok(Array.isArray(entries), 'Browser case replacements must be an array')
  return entries
}

function caseKey({ lane, id }) {
  assert.ok(typeof lane === 'string' && lane && typeof id === 'string' && id)
  return JSON.stringify([lane, id])
}

function declarations(entries) {
  assert.ok(Array.isArray(entries), 'Browser case replacements must be an array')
  const cases = new Map()
  for (const { source, successors, guarantees } of entries) {
    const key = caseKey(source)
    assert.ok(!cases.has(key), 'Duplicate browser case replacement')
    assert.ok(typeof guarantees === 'string' && guarantees.trim(), 'Missing replacement guarantees')
    assert.ok(Array.isArray(successors) && successors.length, 'Missing replacement successors')
    const keys = successors.map(caseKey)
    assert.equal(new Set(keys).size, keys.length, 'Duplicate replacement successor')
    assert.ok(!keys.includes(key), 'Browser case cannot replace itself')
    cases.set(key, keys)
  }
  return cases
}

export function replacementSources(base, head, baseEntries, headEntries) {
  const accepted = declarations(baseEntries)
  const proposed = declarations(headEntries)
  const replaced = new Set()
  for (const [source, successors] of accepted) {
    assert.ok(!base.has(source), `Accepted replacement still contains its source: ${source}`)
    assert.deepEqual(
      proposed.get(source),
      successors,
      `Changed accepted browser replacement: ${source}`
    )
    for (const successor of successors) {
      assert.ok(
        base.has(successor) || accepted.has(successor),
        `Missing accepted browser successor in base: ${successor}`
      )
    }
  }
  for (const [source, successors] of proposed) {
    assert.ok(!head.has(source), `Browser replacement source still runs: ${source}`)
    if (!accepted.has(source)) {
      assert.ok(base.has(source), `Unknown browser replacement source: ${source}`)
      replaced.add(source)
    }
    for (const successor of successors) {
      assert.ok(
        head.has(successor) || proposed.has(successor),
        `Missing browser replacement successor: ${successor}`
      )
    }
  }
  const visited = new Set()
  for (const source of proposed.keys()) {
    assertAcyclic(source, proposed, new Set(), visited)
  }
  return replaced
}

function assertAcyclic(source, cases, path, visited) {
  if (visited.has(source)) return
  const successors = cases.get(source)
  if (!successors) return
  assert.ok(!path.has(source), `Cyclic browser replacement: ${source}`)
  path.add(source)
  for (const successor of successors) assertAcyclic(successor, cases, path, visited)
  path.delete(source)
  visited.add(source)
}
