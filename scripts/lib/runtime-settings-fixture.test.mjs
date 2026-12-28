import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import {
  launchApi2,
  readSettingsProofTarget,
  readyApi2,
  stopApi2,
} from '../stand/runtime-settings-api2.mjs'

test('fixture repeats only supervisor admission timeout and still requires complete proof', async () => {
  const m = { purpose: 'e2e', runToken: 'fixture', relay: 'fixture', attempt: 'a'.repeat(36) }
  const timeout = Object.assign(new Error('child failed'), {
    stderr: '\nError: Run supervisor unavailable\n',
  })
  const foreign = new Error('Run generation/target mismatch')
  let calls = 0
  const read = async () => {
    if (++calls === 1) throw timeout
    return JSON.stringify(m)
  }
  assert.deepEqual(await readSettingsProofTarget(read), m)
  assert.equal(calls, 2)

  for (const [error, expected] of [
    [timeout, 2],
    [foreign, 1],
  ]) {
    calls = 0
    await assert.rejects(
      readSettingsProofTarget(async () => {
        calls++
        throw error
      }),
      error
    )
    assert.equal(calls, expected)
  }
  await assert.rejects(
    readSettingsProofTarget(async () => JSON.stringify({ ...m, relay: '' })),
    /Invalid proof stand/
  )
})

const prefix = '/tmp/owned-fixture'
function container() {
  let now = 0,
    exited = false,
    log = '',
    pidFile
  const signals = [],
    errors = []
  const proc = (pid) => '/proc/' + pid + '/cmdline'
  let command = ''
  const fs = {
    existsSync: (file) => file === prefix + '.pid' && pidFile !== undefined,
    readFileSync(file) {
      if (file === prefix + '.pid' && pidFile !== undefined) return pidFile
      if (file === prefix + '.log') return log
      if (file === proc(pidFile) && command) return command
      throw Object.assign(new Error('Missing fixture file'), { code: 'ENOENT' })
    },
    writeFileSync(file, id, { flag }) {
      assert.equal(file, prefix + '.pid')
      assert.equal(flag, 'wx')
      if (pidFile !== undefined) throw Error('EEXIST')
      pidFile = id
    },
    unlinkSync(file) {
      assert.equal(file, prefix + '.pid')
      pidFile = undefined
    },
  }
  const vm = {
    require(id) {
      if (id === 'node:fs') return fs
      assert.equal(id, './dist/main.js')
      command = launchApi2(prefix)
    },
    console: { error: (e) => errors.push(e) },
    Date: { now: () => now },
    setTimeout(fn, ms) {
      if (ms === 300000) return { unref() {} }
      now += ms
      if (exited) command = ''
      fn()
    },
    process: { pid: 12345, kill: (id, signal) => signals.push([id, signal]) },
  }
  const run = (program) => runInNewContext(program(prefix), { ...vm })
  return {
    run,
    signals,
    errors,
    pid: () => pidFile,
    ready() {
      log = 'AMCore [web] running on http://localhost:5003'
    },
    exit() {
      exited = true
    },
    replace(cmd) {
      command = cmd
    },
  }
}

test('fixture waits for owned API2 to exit before allowing a fresh start', async () => {
  const c = container()
  c.run(launchApi2)
  assert.throws(() => c.run(launchApi2), /EEXIST/)
  c.exit()
  await c.run(stopApi2)
  assert.deepEqual(c.signals, [[12345, 'SIGTERM']])
  assert.equal(c.pid(), undefined)
  c.run(launchApi2)
  c.ready()
  await c.run(readyApi2)
  assert.deepEqual(c.errors, [])
})

test('fixture keeps foreign and non-exiting PID records and requires readiness', async () => {
  for (const foreign of [false, true]) {
    const c = container()
    c.run(launchApi2)
    if (foreign) c.replace('other node script')
    await c.run(stopApi2)
    assert.deepEqual(c.errors, [foreign ? 'Foreign proof pid' : 'Proof API2 did not exit'])
    assert.equal(c.signals.length, foreign ? 0 : 1)
    assert.equal(c.pid(), '12345')
  }
  const c = container()
  c.run(launchApi2)
  await c.run(readyApi2)
  assert.deepEqual(c.errors, ['Proof API2 did not become ready'])
})
