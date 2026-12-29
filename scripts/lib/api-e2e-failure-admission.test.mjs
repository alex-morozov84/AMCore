import assert from 'node:assert/strict'
import { relative } from 'node:path'
import { test } from 'node:test'
import { root } from '../api-e2e/paths.mjs'
import { displayPath } from '../api-e2e/diagnostic.mjs'
import { exerciseRun } from './api-e2e-run-test-support.mjs'
import { cleanupE2E } from '../../apps/api/test/e2e-cleanup.ts'
import { closeOwnedQueueGraph } from '../../apps/api/test/queue-graph-cleanup.ts'

test('F4 custom rejected/hanging module close still stops Redis and retains cleanup failure', async () => {
  for (const mode of ['reject', 'hang']) {
    const order = []
    await assert.rejects(
      closeOwnedQueueGraph(
        {
          module: {
            close: async () => {
              order.push('module')
              if (mode === 'reject') throw new Error('module close rejected')
              await new Promise(() => {})
            },
          },
          redis: {
            stop: async () => {
              order.push('redis')
            },
          },
        },
        cleanupE2E,
        10
      ),
      AggregateError
    )
    assert.deepEqual(order, ['module', 'redis'])
  }
})
test('F4 parent retains first execution diagnostic and records later cleanup error; no next child', async () => {
  const { spawned, report, error } = await exerciseRun(undefined, {
    executionError: 'first execution fault',
    cleanupError: 'later inspection fault',
  })
  assert.equal(spawned.length, 1)
  assert.equal(report.success, false)
  assert.match(error.message, /execution failed.*cleanup failed/)
  assert.doesNotMatch(error.message, /first execution fault|later inspection fault/)
  assert.equal(report.attempts[0].diagnostic, 'first execution fault')
  assert.ok(
    report.attempts[0].diagnostics.some((item) => item.message === 'later inspection fault')
  )
})
test('F5 only complete ordinary failure permits next child; incomplete metadata never does', async () => {
  const complete = await exerciseRun()
  assert.match(complete.error.message, /first.e2e-spec.ts: test #1 failed/)
  assert.doesNotMatch(complete.error.message, /abnormal|forced|replayed/i)
  assert.ok(complete.error.message.endsWith(displayPath(relative(root, complete.reportPath))))
  assert.equal(complete.spawned.length, 2)
  assert.equal(complete.report.success, false)
  assert.equal(complete.report.attempts[0].lifecycleFailure, false)
  for (const change of [
    (data) => {
      data.rows.pop()
    },
    (data) => {
      data.rows[2].attempt = 'wrong'
    },
    (data) => {
      delete data.rows[2].assertions[0].retryReasons
    },
    (data) => {
      data.rows.push(data.rows[2])
    },
    (data) => {
      data.rows[2].assertions[0].status = 'pending'
    },
    (data) => {
      data.result.forced = true
      data.result.exit = 0
    },
    (data) => {
      data.rows.push({ event: 'cleanup-failure', attempt: data.rows[0].attempt })
    },
  ]) {
    const { spawned, report } = await exerciseRun(change)
    assert.equal(spawned.length, 1)
    assert.equal(report.success, false)
    assert.equal(report.attempts[0].lifecycleFailure, true)
  }
})

test('one failed suite reports the assertion without untrusted data', async () => {
  const marker = 'private@example.test\n::error::secret\x1b[31m##[error]'
  const { error, report } = await exerciseRun(
    ({ rows }) => {
      Object.assign(rows[2], { firstError: marker, titleIndex: marker, matcher: marker })
      rows[2].assertions[0].title = marker
    },
    { count: 1 }
  )
  assert.equal(report.success, false)
  assert.match(error.message, /first.e2e-spec.ts: test #1 failed \(Jest assertion failed\)/)
  assert.doesNotMatch(error.message, /private|secret|::|##\[|Incomplete shard/)
  assert.ok(!error.message.includes('\x1b'))
  assert.ok(!displayPath(marker).includes('\x1b'))
  assert.doesNotMatch(displayPath('path with spaces/' + marker), /[\r\n]|::|##\[/)
})

test('a later crash cannot hide the earlier assertion or admit a third child', async () => {
  const { error, spawned, report } = await exerciseRun(undefined, {
    count: 3,
    next({ result, rows }) {
      Object.assign(result, { signal: 'SIGKILL', exit: null })
      rows.pop()
    },
  })
  assert.equal(spawned.length, 2)
  assert.equal(report.success, false)
  assert.match(
    error.message,
    /first.e2e-spec.ts: test #1 failed.*second.e2e-spec.ts: process terminated by signal, incomplete.*Incomplete shard/s
  )
})

test('cleanup refusal preserves observed test failure but prevents continuation', async () => {
  for (const options of [{ clean: false }, { cleanupError: 'secret' }]) {
    const { error, spawned, report } = await exerciseRun(undefined, options)
    assert.equal(spawned.length, 1)
    assert.equal(report.success, false)
    assert.match(error.message, /test #1 failed.*cleanup failed/)
    assert.doesNotMatch(error.message, /secret/)
  }
})

test('only all passing attempts resolve successfully', async () => {
  const { error, report } = await exerciseRun(undefined, { success: true })
  assert.equal(error, null)
  assert.equal(report.success, true)
})

test('lifecycle and incomplete evidence have distinct summaries', async () => {
  for (const [pattern, change] of [
    [/replayed process/, ({ result }) => Object.assign(result, { spawns: 2 })],
    [/retried test/, ({ rows }) => Object.assign(rows[2].assertions[0], { invocations: 2 })],
    [/incomplete or invalid report/, ({ rows }) => rows.pop()],
    [/incomplete or invalid report/, ({ rows }) => rows.shift()],
    [/incomplete or invalid report/, ({ rows }) => delete rows[2].assertions[0].retryReasons],
    [
      /suite runtime error/,
      ({ rows }) => Object.assign(rows[2], { runtimeError: true, assertions: [] }),
    ],
    [/forced termination/, ({ result }) => Object.assign(result, { forced: true })],
    [/abnormal process exit/, ({ result }) => Object.assign(result, { exit: 7 })],
  ]) {
    const { error, report, spawned } = await exerciseRun(change)
    assert.match(error.message, pattern)
    assert.equal(report.success, false)
    assert.equal(spawned.length, 1)
  }
})

test('both ordinary failures survive final validation', async () => {
  const { error, report } = await exerciseRun(undefined, {
    next({ result, final, rows }) {
      result.exit = 1
      final.success = rows[3].success = false
      rows[2].failure = true
      rows[2].assertions[0].status = 'failed'
    },
  })
  assert.match(
    error.message,
    /first.e2e-spec.ts: test #1 failed.*second.e2e-spec.ts: test #1 failed/s
  )
  assert.equal(report.success, false)
  assert.ok(report.attempts.every((item) => item.lifecycleFailure === false))
})

test('bad evidence in the next suite retains both causes and the report', async () => {
  for (const invalid of [
    { invocations: { toString: 'invalid' } },
    { invocations: '2' },
    { retryReasons: 'private' },
  ]) {
    const { error, report, spawned } = await exerciseRun(undefined, {
      count: 3,
      next({ rows }) {
        Object.assign(rows[2].assertions[0], invalid)
      },
    })
    assert.equal(spawned.length, 2)
    assert.equal(report.success, false)
    assert.equal(report.attempts[1].rows.length, 4)
    assert.match(
      error.message,
      /first.*test #1 failed.*second.*incomplete or invalid report.*Report: .*report.json/s
    )
    assert.doesNotMatch(error.message, /retried test|private/)
  }
})

test('missing or contradictory evidence remains visible alongside other failures', async () => {
  const signal = await exerciseRun(({ result, rows }) => {
    result.signal = 'SIGKILL'
    rows.shift()
  })
  assert.match(signal.error.message, /signal, incomplete or invalid report/)
  const cleanup = await exerciseRun(({ rows, final }) => {
    final.success = true
    rows.push({ event: 'cleanup-failure', attempt: rows[0].attempt })
  })
  assert.match(
    cleanup.error.message,
    /test #1 failed.*incomplete or invalid report, cleanup failed/
  )
})
