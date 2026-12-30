import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { exerciseRun } from './api-e2e-run-test-support.mjs'

test('fork guide loads dependencies and accepts only the tested HEAD', async (t) => {
  const guide = readFileSync('docs/operations/fork-update-checks.md', 'utf8')
  const blocks = [...guide.matchAll(/<<'JS'\n([\s\S]*?)\nJS\n/g)].map((m) => m[1])
  assert.equal(blocks.length, 2)
  const [api, db] = blocks
  for (const input of blocks)
    execFileSync(process.execPath, ['--input-type=module', '--check'], { input })

  // Load the example's dependencies without starting a container.
  const imports = db.match(/^.*?(?=^async function )/ms)[0]
  execFileSync(process.execPath, ['--input-type=module', '-', 'old', resolve('apps/api')], {
    input: imports + '\nassert(PostgreSqlContainer.prototype.start && Client.prototype.connect)',
  })

  const dir = mkdtempSync(join(tmpdir(), 'fork-api-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'focused'))
  const { report } = await exerciseRun(undefined, { count: 1, success: true })
  const [a] = report.attempts
  const plan = { sha: report.sha, inputs: 'fixture', run: 'local', runAttempt: '1' }
  const save = (file, value) => writeFileSync(join(dir, file), JSON.stringify(value))
  save('plan.json', { ...plan, shards: [{ id: 'focused', paths: report.paths }] })
  save('focused/report.json', { ...report, inputs: plan.inputs, shard: 'focused' })
  save('focused/' + a.id + '.json', a.final)
  const rows = a.rows.map((row) => JSON.stringify(row) + '\n').join('')
  writeFileSync(join(dir, 'focused', a.id + '.jsonl'), rows)
  // Replace execution only. Keep the imports and report checks from the guide.
  const [, start, end] = api.match(/^(.*?)const before = .*?(const plan = .*)$/s)
  save('before', { head: plan.sha, inputs: plan.inputs })
  const args = ['--input-type=module', '-', 'parent', 'release', 'tree', a.path]
  const verify = () =>
    execFileSync(process.execPath, args, {
      input: start + "const before = JSON.parse(read('before'))\n" + end,
      env: { ...process.env, API_E2E_OUTPUT: dir },
      stdio: 'pipe',
    })
  verify()
  assert.equal(JSON.parse(readFileSync(join(dir, 'verified'))).id, a.id)
  rmSync(join(dir, 'verified'))
  save('focused/report.json', { ...report, inputs: plan.inputs, shard: 'focused', sha: 'parent' })
  assert.throws(verify, /AssertionError/)
})
