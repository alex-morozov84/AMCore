import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { createPressureGate, macMemorySignals } from './resources/pressure.mjs'

const entry = new URL('./resources.mjs', import.meta.url)
const cli = process.execPath
const skip = !['darwin', 'linux'].includes(process.platform)

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'amcore-resources-test-'))
  await mkdir(join(home, 'fork'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const preload = join(home, 'pressure-fixture.mjs')
  const pressure = join(home, 'load')
  const checked = join(home, 'load-checked')
  const mock = `
    import { existsSync, writeFileSync } from 'node:fs'
    import { setTimeout as delay } from 'node:timers/promises'
    export function createPressureGate() {
      return {
        reset() {},
        async check(signal) {
          if (!existsSync(${JSON.stringify(pressure)})) return { ready: true }
          writeFileSync(${JSON.stringify(checked)}, '')
          await delay(350, undefined, { signal })
          return { reason: 'high CPU load' }
        },
      }
    }
  `
  await writeFile(
    preload,
    `
    import { registerHooks } from 'node:module'
    registerHooks({ resolve(specifier, context, next) {
      if (specifier === './pressure.mjs') {
        return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(mock)}), shortCircuit: true }
      }
      return next(specifier, context)
    } })
  `
  )
  function start(args, extra = {}) {
    const { env: overrides, script = entry.pathname, ...options } = extra
    const env = { ...process.env, HOME: home, GITHUB_ACTIONS: 'false', ...overrides }
    delete env.AMCORE_RESOURCE_MODE
    delete env.AMCORE_RESOURCE_OPERATION
    const child = spawn(cli, ['--import', preload, script, ...args], { cwd: home, env, ...options })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (data) => {
      stdout += data
    })
    child.stderr.on('data', (data) => {
      stderr += data
    })
    const exited = once(child, 'exit')
    const result = once(child, 'close').then(([code, signal]) => ({ code, signal, stdout, stderr }))
    t.after(() => child.kill('SIGKILL'))
    return { child, result, exited, errors: () => stderr }
  }
  async function eventually(check, attempts = 90) {
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (await check()) return
      await delay(50)
    }
    assert.fail('Timed out waiting for resource fixture')
  }
  async function waitFor(name, attempts) {
    await eventually(
      () =>
        access(join(home, name)).then(
          () => true,
          () => false
        ),
      attempts
    )
  }
  async function status() {
    const result = await start([]).result
    assert.equal(result.code, 0, result.stderr)
    return result.stdout
  }
  function block(name, options) {
    return start(
      [
        'task',
        name,
        '--',
        cli,
        '-e',
        `
      const fs=require('node:fs')
      fs.writeFileSync(${JSON.stringify(join(home, name))}, 'started')
      const timer=setInterval(()=>{
        if(fs.existsSync(${JSON.stringify(join(home, name + '.stop'))})) clearInterval(timer)
      },25)
      setTimeout(()=>process.exit(101),12000).unref()
    `,
      ],
      options
    )
  }
  const unblock = (name) => writeFile(join(home, name + '.stop'), '')
  return { home, start, eventually, waitFor, status, block, unblock, pressure, checked }
}

test(
  'five waiting commands survive writer contention with the same IDs and FIFO order',
  { skip },
  async (t) => {
    const { home, block, unblock, waitFor, status, eventually } = await fixture(t)
    const owner = block('writer-holder')
    await waitFor('writer-holder')
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(home, '.amcore/resources/queue.sqlite'), { timeout: 1000 })
    t.after(() => db.close())
    const pending = []
    for (let i = 1; i <= 5; i++) {
      pending.push(block('reader-' + i))
      await eventually(async () => (await status()).includes('waiting #' + i + ' |'))
    }
    const ids = () =>
      db.prepare("SELECT id FROM operations WHERE state='waiting' ORDER BY rowid").all()
    const before = ids()
    db.exec('BEGIN IMMEDIATE')
    try {
      await eventually(() => pending.every((p) => p.errors().includes('Queue database busy')))
      assert.deepEqual(ids(), before)
    } finally {
      db.exec('ROLLBACK')
    }
    await unblock('writer-holder')
    assert.equal((await owner.result).code, 0)
    for (const [i, p] of pending.entries()) {
      await waitFor('reader-' + (i + 1))
      assert.deepEqual(ids(), before.slice(i + 1))
      await unblock('reader-' + (i + 1))
      assert.equal((await p.result).code, 0)
    }
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
  }
)

test(
  'SQLite repeats only a BUSY boundary, including COMMIT under a reader',
  { skip },
  async (t) => {
    const { home } = await fixture(t)
    const { transaction } = await import('./resources/store.mjs')
    const { DatabaseSync } = await import('node:sqlite')
    const file = join(home, 'local.sqlite')
    const reader = new DatabaseSync(file)
    const db = new DatabaseSync(file)
    t.after(() => {
      db.close()
      reader.close()
    })
    db.exec('CREATE TABLE n(value INTEGER); INSERT INTO n VALUES (0)')
    reader.exec('BEGIN; SELECT * FROM n')
    let commits = 0,
      calls = 0
    const exec = db.exec.bind(db)
    db.exec = (sql) => {
      if (sql === 'COMMIT' && ++commits === 1)
        globalThis.setImmediate(() => reader.exec('ROLLBACK'))
      return exec(sql)
    }
    await transaction(db, () => {
      calls++
      db.exec('UPDATE n SET value=value+1')
    })
    assert.equal(calls, 1)
    assert.ok(commits >= 2)
    assert.equal(db.prepare('SELECT value FROM n').get().value, 1)
    reader.exec('BEGIN IMMEDIATE')
    const controller = new globalThis.AbortController()
    const pending = transaction(db, () => assert.fail('cancelled payload'), controller.signal)
    controller.abort()
    await assert.rejects(pending, { name: 'AbortError' })
    reader.exec('ROLLBACK')
    const cancelCommit = new globalThis.AbortController()
    reader.exec('BEGIN; SELECT * FROM n')
    db.exec = (sql) => {
      if (sql === 'COMMIT') globalThis.setImmediate(() => cancelCommit.abort())
      return exec(sql)
    }
    await assert.rejects(
      transaction(db, () => db.exec('UPDATE n SET value=value+1'), cancelCommit.signal),
      { name: 'AbortError' }
    )
    reader.exec('ROLLBACK')
    assert.equal(db.isTransaction, false)
    assert.equal(db.prepare('SELECT value FROM n').get().value, 1)
    const failure = Object.assign(new Error('busy in body'), { errcode: 5 })
    await assert.rejects(
      transaction(db, () => {
        calls++
        throw failure
      }),
      (e) => e === failure
    )
    assert.equal(calls, 2)
    assert.equal(db.isTransaction, false)
  }
)

test(
  'successful external command keeps its acknowledgement through SQLite contention',
  { skip },
  async (t) => {
    const { home, start, eventually, status, waitFor } = await fixture(t)
    const { DatabaseSync } = await import('node:sqlite')
    const done = join(home, 'return')
    const child = start([
      'run',
      '--docker',
      '--',
      cli,
      '-e',
      `
    const fs=require('node:fs')
    fs.writeFileSync('executed','once',{flag:'wx'})
    const interval=setInterval(()=>{if(fs.existsSync('return'))clearInterval(interval)},10)
  `,
    ])
    await waitFor('executed')
    const db = new DatabaseSync(join(home, '.amcore/resources/queue.sqlite'), { timeout: 1000 })
    t.after(() => db.close())
    db.exec('BEGIN IMMEDIATE')
    try {
      await writeFile(done, '')
      await eventually(() => child.errors().includes('Queue database busy'))
      assert.equal(db.prepare('SELECT docker FROM operations').get().docker, 1)
    } finally {
      db.exec('ROLLBACK')
    }
    const result = await child.result
    assert.equal(result.code, 0, result.stderr)
    assert.doesNotMatch(await status(), /recovering|running/)
  }
)

test(
  'SQLite retries only COMMIT for a waiter and for the final Docker result, preserving debt on expiry',
  { skip },
  async (t) => {
    const { home, start, status } = await fixture(t)
    const script = join(home, 'reader.mjs')
    await writeFile(
      script,
      `
      import assert from 'node:assert/strict'
      import { DatabaseSync } from 'node:sqlite'
      import { performance } from 'node:perf_hooks'
      import { withResources, withDockerAttempt, standBuildOperation, updateStandBuild }
        from ${JSON.stringify(new URL('./resources/scope.mjs', import.meta.url).href)}
      const reader = new DatabaseSync('.amcore/resources/queue.sqlite')
      const clock = performance.now.bind(performance)
      const exec = DatabaseSync.prototype.exec
      let calls = 0, busy = 0, waitingId
      const waiter = process.argv[2] === 'waiter'
      DatabaseSync.prototype.exec = function(sql) {
        if (waiter && sql === 'COMMIT' && !busy) {
          const row = this.prepare("SELECT id FROM operations WHERE state='waiting'").get()
          if (waitingId) {
            assert.equal(row.id, waitingId)
            reader.exec('BEGIN; SELECT * FROM operations')
          } else waitingId = row.id
        }
        try {
          return exec.call(this, sql)
        } catch (error) {
          if (sql === 'COMMIT' && error.errcode === 5 && reader.isTransaction) {
            busy++
            // Release the real reader and advance only this process's elapsed time.
            reader.exec('ROLLBACK')
            Object.defineProperty(performance,'now',{value:()=>clock()+Number(process.argv[3])})
          }
          throw error
        }
      }
      const result = () => {
        calls++
        reader.exec('BEGIN; SELECT * FROM operations')
      }
      const task = withResources('command', async () => {
        if (waiter) {
          assert.equal(standBuildOperation(), waitingId)
          calls++
          return
        }
        if (process.argv[2] === 'opaque') return withDockerAttempt(result)
        const id = standBuildOperation()
        await updateStandBuild(id, 'isolated', true)
        result()
        await updateStandBuild(id, 'isolated')
      })
      if (process.argv[3] === '8100')
        await assert.rejects(task, /SQLite could not record the Docker result.*COMMIT/)
      else await task
      assert.equal(calls, 1)
      assert.equal(busy, 1)
      assert.equal(reader.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
      reader.close()
    `
    )
    await status()
    for (const kind of ['opaque', 'stand', 'waiter']) {
      const completed = await start([kind, '5700'], { script }).result
      assert.equal(completed.code, 0, completed.stderr)
      assert.doesNotMatch(await status(), /recovering|running/)
    }
    const expired = await start(['opaque', '8100'], { script }).result
    assert.equal(expired.code, 0, expired.stderr)
    assert.doesNotMatch(expired.stderr, /failed. Check the original builder/)
    assert.match(await status(), /recovering.*Docker outcome unconfirmed/)
  }
)

test(
  'a grant that went stale during COMMIT needs a new sample before launch',
  { skip },
  async (t) => {
    const { home, start } = await fixture(t)
    const script = join(home, 'stale.mjs')
    await writeFile(
      script,
      `
    import {DatabaseSync} from 'node:sqlite'
    import {performance} from 'node:perf_hooks'
    import assert from 'node:assert/strict'
    import {withResources} from ${JSON.stringify(new URL('./resources/scope.mjs', import.meta.url).href)}
    const exec=DatabaseSync.prototype.exec
    let grants=0
    const clock=performance.now.bind(performance)
    DatabaseSync.prototype.exec=function(sql) {
      const result=exec.call(this,sql)
      if(sql==='COMMIT' && this.prepare("SELECT id FROM operations WHERE state='running'").get()) {
        if(++grants===1)Object.defineProperty(performance,'now',{value:()=>clock()+2000})
      }
      return result
    }
    await withResources('sample',()=>assert.equal(grants,2))
    assert.equal(grants,2)
  `
    )
    const result = await start([], { script }).result
    assert.equal(result.code, 0, result.stderr)
  }
)

test(
  'one interrupt during stand registration cannot get lost behind a recovering build',
  { skip },
  async (t) => {
    const { home, start, status, eventually } = await fixture(t)
    const { DatabaseSync } = await import('node:sqlite')
    await status()
    const db = new DatabaseSync(join(home, '.amcore/resources/queue.sqlite'), { timeout: 1000 })
    t.after(() => db.close())
    db.prepare(
      `INSERT INTO operations (id, label, project, cwd, pid, time, state, docker)
     VALUES ('other', 'build', 'other', ?, -1, ?, 'recovering', 1)`
    ).run(home, Date.now())
    const rows = () => db.prepare('SELECT * FROM operations ORDER BY rowid').all()
    const before = rows()
    db.exec('BEGIN IMMEDIATE')
    const script = join(home, 'cancel.mjs')
    await writeFile(
      script,
      `import { standCancellationSignal } from '${new URL('./stand/process.mjs', import.meta.url)}'
      standCancellationSignal().addEventListener('abort', () => console.error('abort observed'))
      await import('${new URL('./stand.mjs', import.meta.url)}')`
    )
    const attempt = start(['e2e', '--id', randomUUID()], { script })
    try {
      await eventually(() => attempt.errors().includes('busy during BEGIN IMMEDIATE'))
      attempt.child.kill('SIGINT')
      await eventually(() => attempt.errors().includes('abort observed'))
    } finally {
      db.exec('ROLLBACK')
    }
    await eventually(
      () => attempt.child.exitCode !== null || attempt.errors().includes('waiting for resources')
    )
    assert.doesNotMatch(attempt.errors(), /waiting for resources/)
    assert.equal((await attempt.result).code, 130)
    assert.deepEqual(rows(), before)
  }
)

test('FIFO spans working directories and removes an interrupted waiter', { skip }, async (t) => {
  const { home, block, status, waitFor, eventually, unblock } = await fixture(t)
  const first = block('first')
  await waitFor('first')
  const cancelled = block('cancelled')
  await eventually(async () => /waiting #1 .*cancelled/.test(await status()))
  const second = block('second', { cwd: join(home, 'fork') })
  await eventually(async () => /waiting #2 .*second/.test(await status()))
  cancelled.child.kill('SIGINT')
  assert.equal((await cancelled.result).code, 130)
  assert.match(await status(), /waiting #1 .*second/)
  await unblock('first')
  assert.equal((await first.result).code, 0)
  await waitFor('second')
  await unblock('second')
  assert.equal((await second.result).code, 0)
  assert.doesNotMatch(await status(), /running|waiting/)
})

test(
  'owner SIGKILL leaves its slot occupied until the registered group exits',
  { skip },
  async (t) => {
    const { home, start, block, status, waitFor, eventually, unblock } = await fixture(t)
    const script = join(home, 'runner.mjs')
    const command = new URL('./resources/command.mjs', import.meta.url)
    await writeFile(
      script,
      `
      import { runEntry } from ${JSON.stringify(command.href)}
      import { existsSync, writeFileSync } from 'node:fs'
      await runEntry('orphan', () => {
        writeFileSync('orphan', 'started')
        return new Promise((resolve) => {
          const timer = setInterval(() => {
            if (existsSync('orphan.stop')) { clearInterval(timer); resolve() }
          },25)
          setTimeout(() => process.exit(101), 12000).unref()
        })
      })
    `
    )
    const first = start([], { script })
    await waitFor('orphan')
    first.child.kill('SIGKILL')
    assert.deepEqual(await first.exited, [null, 'SIGKILL'])
    const second = block('after-orphan')
    await eventually(async () => /waiting #1 .*after-orphan/.test(await status()))
    assert.match(await status(), /running .*orphan/)
    await unblock('orphan')
    await waitFor('after-orphan')
    await unblock('after-orphan')
    assert.equal((await second.result).code, 0)
  }
)

test(
  'Docker recovery rejects a live owner and releases an uncertain operation once',
  { skip },
  async (t) => {
    const { start, status, eventually, block, waitFor, unblock } = await fixture(t)
    const first = start(['run', '--docker', '--', cli, '-e', 'setTimeout(()=>process.exit(8),900)'])
    await eventually(async () => /running .*Docker outcome unconfirmed/.test(await status()))
    const [, id] = /running \| ([a-f0-9-]+) \|/.exec(await status())
    const resolve = () =>
      start(['resolve', id, '--accept-uncertain-docker', 'Checked the isolated Docker operation'])
    assert.equal((await resolve().result).code, 1)
    assert.equal((await first.result).code, 8)
    const second = block('after-docker')
    await eventually(async () => /waiting #1 .*after-docker/.test(await status()))
    assert.match(await status(), /recovering/)
    await eventually(() =>
      second.errors().includes(`pnpm resources resolve ${id} --accept-uncertain-docker`)
    )
    assert.match(second.errors(), /No verified Docker result/)
    const results = await Promise.all([resolve().result, resolve().result])
    assert.deepEqual(results.map(({ code }) => code).sort(), [0, 1])
    await waitFor('after-docker')
    await unblock('after-docker')
    assert.equal((await second.result).code, 0)
  }
)

test(
  'limit two and disable use one configuration outside the working copies',
  { skip },
  async (t) => {
    const { home, block, status, waitFor, eventually, unblock } = await fixture(t)
    await status()
    const config = join(home, '.amcore', 'resources', 'config.json')
    await writeFile(config, JSON.stringify({ limit: 2 }))
    const first = block('one')
    await waitFor('one')
    const second = block('two')
    await waitFor('two')
    const last = block('last', { cwd: join(home, 'fork') })
    await eventually(async () => /waiting #1 .*last/.test(await status()))
    await writeFile(config, JSON.stringify({ enabled: false }))
    await waitFor('last')
    for (const name of ['one', 'two', 'last']) await unblock(name)
    assert.deepEqual(
      await Promise.all([first, second, last].map(async (op) => (await op.result).code)),
      [0, 0, 0]
    )
  }
)

test('an unsuccessful Docker pending write refuses to start the payload', { skip }, async (t) => {
  const { home, start, status } = await fixture(t)
  await status()
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(home, '.amcore', 'resources', 'queue.sqlite'))
  try {
    db.exec(`CREATE TRIGGER reject_docker BEFORE UPDATE OF docker ON operations
      WHEN NEW.docker > OLD.docker BEGIN SELECT RAISE(ABORT, 'injected pending failure'); END`)
  } finally {
    db.close()
  }
  const marker = join(home, 'unexpected')
  const attempt = await start([
    'run',
    '--docker',
    '--',
    cli,
    '-e',
    `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'started')`,
  ]).result
  assert.equal(attempt.code, 1)
  assert.match(attempt.stderr, /injected pending failure/)
  await assert.rejects(access(marker), { code: 'ENOENT' })
  assert.doesNotMatch(await status(), /recovering/)
})

test(
  'an empty queue waits for host load, shows why, and resumes the same request',
  { skip },
  async (t) => {
    const { home, pressure, block, eventually, status, waitFor, unblock } = await fixture(t)
    await writeFile(pressure, '')
    const task = block('payload')
    await eventually(async () => (await status()).includes('high CPU load (last check'))
    await assert.rejects(access(join(home, 'payload')))
    await rm(pressure)
    await waitFor('payload')
    await unblock('payload')
    assert.equal((await task.result).code, 0)
  }
)

test('cancellation during the probe prevents payload launch', { skip }, async (t) => {
  const { home, pressure, block, status, waitFor } = await fixture(t)
  await writeFile(pressure, '')
  const task = block('cancelled-probe')
  await waitFor('load-checked')
  task.child.kill('SIGINT')
  assert.equal((await task.result).code, 130)
  assert.doesNotMatch(await status(), /cancelled-probe/)
  await assert.rejects(access(join(home, 'cancelled-probe')))
})

test('pressure requires a fresh recovery series; missing data cannot hide known overload', async () => {
  const windows = []
  const readings = [
    { 'memory pressure': true, 'high CPU load': undefined },
    {},
    { 'memory pressure': false, 'high CPU load': false },
    { 'memory pressure': false, 'high CPU load': false },
    { 'memory pressure': false, 'high CPU load': false },
  ]
  const gate = createPressureGate(async (ms) => {
    windows.push(ms)
    return readings.shift()
  })
  assert.equal((await gate.check()).reason, 'memory pressure')
  assert.equal((await gate.check()).reason, 'recovery from memory pressure unconfirmed')
  assert.equal((await gate.check()).reason, 'checking that load has settled')
  assert.equal((await gate.check()).reason, 'checking that load has settled')
  assert.deepEqual(await gate.check(), { ready: true, reason: '' })
  assert.deepEqual(windows, [1000, 2000, 2000, 2000, 2000])
})

test('a gap between idle samples restarts the recovery series', async () => {
  let now = 100
  const gate = createPressureGate(
    async () => ({ 'high CPU load': false }),
    () => now
  )
  gate.reset()
  assert.equal((await gate.check()).ready, undefined)
  now += 300
  assert.equal((await gate.check()).ready, undefined)
  now += 3000
  assert.equal((await gate.check()).ready, undefined)
  assert.equal((await gate.check()).ready, undefined)
  assert.equal((await gate.check()).ready, true)
})

test('Mac pressure and swap cannot clear each other after a sensor is lost', async () => {
  const read = (pressure, swap) => {
    const signals = macMemorySignals(pressure, swap)
    return { 'memory pressure': signals.memory, 'active swapping': signals.swap }
  }
  for (const [first, missing, reason] of [
    [read('4', 0), read('', 0), 'memory pressure'],
    [read('1', 39), read('1', undefined), 'active swapping'],
    [read('2', 10), read('', 10), 'active swapping'],
  ]) {
    let report = first
    const gate = createPressureGate(async () => report)
    assert.equal((await gate.check()).reason, reason)
    report = missing
    for (let attempt = 0; attempt < 4; attempt++)
      assert.match((await gate.check()).reason, new RegExp(reason))
    report = read('1', 0)
    await gate.check()
    await gate.check()
    assert.equal((await gate.check()).ready, true)
  }
  const degraded = createPressureGate(async () => read('', 0))
  assert.equal((await degraded.check()).ready, undefined)
  await degraded.check()
  await degraded.check()
  assert.deepEqual(await degraded.check(), {
    ready: true,
    reason: 'limited load data; effective limit 1',
  })
})

test(
  'a stand phase waits in its current slot, resumes once and clears diagnostics',
  { skip },
  async (t) => {
    const { home, start, status, eventually, waitFor, pressure, block, unblock } = await fixture(t)
    const scope = new URL('./resources/scope.mjs', import.meta.url)
    const script = join(home, 'phase.mjs')
    await writeFile(
      script,
      `
    import { withResources, waitForResourcePhase } from ${JSON.stringify(scope.href)}
    import { writeFileSync, existsSync } from 'node:fs'
    import { setTimeout as delay } from 'node:timers/promises'
    await withResources('local-up', async () => {
      writeFileSync('load', '')
      await waitForResourcePhase('service startup', new AbortController().signal)
      writeFileSync('phase-started', '')
      while (!existsSync('phase-started.stop')) await delay(25)
    })
  `
    )
    const operation = start([], { script })
    await eventually(async () =>
      /running .*local-up.*waiting before service startup: high CPU load/.test(await status())
    )
    const second = block('another-project')
    await eventually(async () => /waiting #1 .*another-project/.test(await status()))
    await assert.rejects(access(join(home, 'phase-started')))
    await rm(pressure)
    await waitFor('phase-started')
    assert.doesNotMatch(await status(), /waiting before service startup/)
    await assert.rejects(access(join(home, 'another-project')))
    await unblock('phase-started')
    assert.equal((await operation.result).code, 0)
    await waitFor('another-project')
    await unblock('another-project')
    assert.equal((await second.result).code, 0)
  }
)

test('cancelling the Docker phase cannot create a pending Docker attempt', { skip }, async (t) => {
  const { home, start, status, eventually } = await fixture(t)
  const scope = new URL('./resources/scope.mjs', import.meta.url)
  const standProcess = new URL('./stand/process.mjs', import.meta.url)
  const script = join(home, 'cancel-phase.mjs')
  await writeFile(
    script,
    `
    import { withResources, waitForResourcePhase, withDockerAttempt } from ${JSON.stringify(scope.href)}
    import { requestCancellation, standCancellationSignal } from ${JSON.stringify(standProcess.href)}
    import { writeFileSync } from 'node:fs'
    process.once('SIGINT', () => { requestCancellation(); process.exitCode = 130 })
    try {
      await withResources('local-up', async () => {
        writeFileSync('load', '')
        const signal = standCancellationSignal()
        await waitForResourcePhase('Docker build', signal)
        await withDockerAttempt(() => writeFileSync('spawned-build', ''), signal)
      })
    } catch (error) {
      if (!standCancellationSignal().aborted) throw error
    }
  `
  )
  const operation = start([], { script })
  await eventually(async () =>
    /running .*local-up.*waiting before Docker build/.test(await status())
  )
  operation.child.kill('SIGINT')
  assert.equal((await operation.result).code, 130)
  assert.doesNotMatch(await status(), /running|recovering|Docker outcome unconfirmed/)
  await assert.rejects(access(join(home, 'spawned-build')))
})

test(
  'packet cleanup prevents a late group collision from delaying the next operation',
  { skip },
  async (t) => {
    const { home, start, block, waitFor, unblock, eventually, status } = await fixture(t)
    const script = join(home, 'packet.mjs')
    await writeFile(
      script,
      `
    import assert from 'node:assert/strict'
    import { connect, rows } from ${JSON.stringify(new URL('./resources/store.mjs', import.meta.url).href)}
    import { registerGroup, withResources } from ${JSON.stringify(new URL('./resources/scope.mjs', import.meta.url).href)}
    import { writeFileSync, existsSync } from 'node:fs'
    import { setTimeout as delay } from 'node:timers/promises'
    const owner = process.pid
    const base = 1000000
    const realKill = process.kill
    const present = new Set([owner])
    const denied = new Set()
    const fakeKill = (pid, signal) => {
      assert.equal(signal, 0)
      if (denied.has(pid)) throw Object.assign(new Error('denied'), { code: 'EPERM' })
      if (!present.has(pid)) throw Object.assign(new Error('absent'), { code: 'ESRCH' })
    }
    process.kill = fakeKill
    const db = await connect()
    await withResources('packet', async () => {
      let peak = 0
      for (let i = 0; i < 3645; i++) {
        const pid = base + (i % 3587)
        Object.defineProperty(process, 'pid', { value: pid })
        await registerGroup()
        peak = Math.max(peak, JSON.parse(rows(db)[0].groups).length)
      }
      assert.equal(peak, 32)
      assert.equal(JSON.parse(rows(db)[0].groups).length, 29)
      for (const i of [200, 600, 1000, 1800, 2300, 3200]) present.add(-(base + i))
      Object.defineProperty(process, 'pid', { value: owner })
      writeFileSync('packet-ready', '')
      while (!existsSync('packet-exit')) await delay(20)
    })
    assert.ok(!rows(db).some(({ label }) => label === 'packet'))
    process.kill = realKill
    while (!existsSync('packet-next.stop')) await delay(20)
    await withResources('live-packet', async () => {
      process.kill = fakeKill
      const row = rows(db).find(({ label }) => label === 'live-packet')
      const live = Array.from({ length: 32 }, (_, i) => base + i)
      for (const pid of live) present.add(-pid)
      denied.add(-live[0])
      db.prepare('UPDATE operations SET groups = ? WHERE id = ?')
        .run(JSON.stringify([...live, live[0], base + 50]), row.id)
      Object.defineProperty(process, 'pid', { value: base + 51 })
      const started = performance.now()
      await registerGroup()
      console.log('Registration with 32 retained groups: ' + (performance.now() - started).toFixed(2) + ' ms')
      assert.deepEqual(JSON.parse(rows(db).find(({ id }) => id === row.id).groups), [...live, base + 51])
      Object.defineProperty(process, 'pid', { value: owner })
    })
    process.kill = realKill
    db.close()
  `
    )
    const run = start([], { script })
    const ready = await Promise.race([waitFor('packet-ready', 600).then(() => null), run.result])
    assert.equal(ready, null, ready?.stderr)
    const next = block('packet-next')
    await eventually(async () => /waiting #1 .*packet-next/.test(await status()))
    const started = Date.now()
    await writeFile(join(home, 'packet-exit'), '')
    await waitFor('packet-next')
    t.diagnostic(`Competing admission completed within ${Date.now() - started} ms`)
    await unblock('packet-next')
    assert.equal((await next.result).code, 0)
    const result = await run.result
    assert.equal(result.code, 0, result.stderr)
    t.diagnostic(result.stdout.trim())
  }
)

test(
  'addressed recovery checks a fresh snapshot and preserves other groups and Docker',
  { skip },
  async (t) => {
    const { home, start, status } = await fixture(t)
    await status()
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(home, '.amcore/resources/queue.sqlite'))
    t.after(() => db.close())
    const group = () =>
      spawn(cli, ['-e', 'setTimeout(() => {}, 8000)'], {
        detached: true,
        stdio: 'ignore',
      })
    const foreign = group()
    const sibling = group()
    const exits = [once(foreign, 'exit'), once(sibling, 'exit')]
    t.after(async () => {
      foreign.kill()
      sibling.kill()
      await Promise.all(exits)
    })
    db.prepare(
      'INSERT INTO operations (id,label,project,cwd,pid,time,state,groups,docker) VALUES (?,?,?,?,?,?,?,?,?)'
    ).run(
      'stuck',
      'test',
      'fixture',
      home,
      -1,
      1,
      'running',
      JSON.stringify([foreign.pid, sibling.pid]),
      2
    )
    const operationId = /^running \| (\S+) \|/m.exec(await status())?.[1]
    assert.equal(operationId, 'stuck')
    db.prepare(
      'INSERT INTO operations (id,label,project,cwd,pid,time,state) VALUES (?,?,?,?,?,?,?)'
    ).run('untouched', 'test', 'fixture', home, -1, 2, 'waiting')
    const read = () => db.prepare('SELECT * FROM operations ORDER BY rowid').all()
    const inspect = async (options) => {
      const result = await start(['inspect', operationId, String(foreign.pid)], options).result
      assert.equal(result.code, 0, result.stderr)
      return /Snapshot: (\w+)/.exec(result.stdout)[1]
    }
    const apply = (snapshot, options, selected = String(foreign.pid)) =>
      start(
        [
          'recover',
          operationId,
          snapshot,
          '--confirm-inactive',
          'Verified fixture group is unrelated',
          selected,
        ],
        options
      ).result
    const denied = join(home, 'denied.cjs')
    await writeFile(
      denied,
      `
      const kill = process.kill
      process.kill = (pid, signal) => {
        if (pid === -${foreign.pid} && signal === 0)
          throw Object.assign(new Error('denied'), { code: 'EPERM' })
        return kill(pid, signal)
      }
    `
    )
    const deniedOptions = { env: { NODE_OPTIONS: '--require=' + denied } }
    const deniedBefore = read()
    assert.match((await apply(await inspect(deniedOptions), deniedOptions)).stderr, /Access denied/)
    assert.deepEqual(read(), deniedBefore)
    const discoveryBefore = read()
    const listing = await start(['inspect', operationId]).result
    assert.equal(listing.code, 0, listing.stderr)
    const discovered = /Group (\d+): present/.exec(listing.stdout)?.[1]
    assert.equal(discovered, String(foreign.pid))
    assert.doesNotMatch(listing.stdout, /Snapshot:/)
    const preview = await start(['inspect', operationId, discovered]).result
    const discoveredSnapshot = /Snapshot: (\w+)/.exec(preview.stdout)?.[1]
    assert.ok(discoveredSnapshot)
    const emptySelection = await start([
      'recover',
      'stuck',
      discoveredSnapshot,
      '--confirm-inactive',
      'Verified fixture evidence',
    ]).result
    assert.equal(emptySelection.code, 1)
    assert.deepEqual(read(), discoveryBefore)
    const initial = await inspect()
    db.prepare("UPDATE operations SET pid = ? WHERE id = 'stuck'").run(process.pid)
    const liveOwner = await inspect()
    const owned = read()
    assert.match((await apply(liveOwner)).stderr, /Owner absence is unconfirmed/)
    assert.deepEqual(read(), owned)
    db.prepare("UPDATE operations SET pid = -1 WHERE id = 'stuck'").run()
    assert.equal(await inspect(), initial)
    const registration = join(home, 'register.mjs')
    await writeFile(
      registration,
      `
      import assert from 'node:assert/strict'
      import { registerGroup } from ${JSON.stringify(new URL('./resources/scope.mjs', import.meta.url).href)}
      import { connect, prune } from ${JSON.stringify(new URL('./resources/store.mjs', import.meta.url).href)}
      if (process.argv[2] === 'probe') {
        const { kill } = process
        const absent = new Set([-${sibling.pid}])
        process.kill = (pid, signal) => {
          if (absent.has(pid)) throw Object.assign(new Error('absent'), { code: 'ESRCH' })
          return kill(pid, signal)
        }
        const db = await connect()
        db.exec('BEGIN IMMEDIATE')
        try {
          const state = db.prepare("SELECT state FROM operations WHERE id = 'stuck'")
          prune(db)
          assert.equal(state.get().state, 'running')
          absent.add(-${foreign.pid})
          prune(db)
          assert.equal(state.get().state, 'recovering')
        } finally {
          db.exec('ROLLBACK')
          db.close()
        }
      } else {
        process.env.AMCORE_RESOURCE_OPERATION = 'stuck'
        Object.defineProperty(process, 'pid', { value: ${foreign.pid} })
        await registerGroup()
      }
    `
    )
    const previous = await inspect()
    const worker = await start([], { script: registration }).result
    assert.equal(worker.code, 0, worker.stderr)
    const registered = read()
    assert.match((await apply(previous)).stderr, /observations changed/)
    assert.deepEqual(read(), registered)
    const probe = await start(['probe'], { script: registration }).result
    assert.equal(probe.code, 0, probe.stderr)
    assert.deepEqual(read(), registered)
    const stale = await inspect()
    db.prepare("UPDATE operations SET decision = 'late update' WHERE id = 'stuck'").run()
    const before = read()
    assert.match((await apply(stale)).stderr, /observations changed/)
    assert.deepEqual(read(), before)
    assert.equal((await apply(await inspect(), undefined, discovered)).code, 0)
    assert.equal(read()[0].groups, JSON.stringify([sibling.pid]))
    assert.deepEqual(read()[1], before[1])
    assert.doesNotThrow(() => process.kill(foreign.pid, 0))
    sibling.kill()
    await exits[1]
    assert.match(await status(), /recovering \| stuck.*Docker outcome unconfirmed/)
    assert.equal(read()[0].groups, '[]')
    assert.equal(read()[0].docker, 2)
    const resolved = await start([
      'resolve',
      operationId,
      '--accept-uncertain-docker',
      'Checked the fixture build',
    ]).result
    assert.equal(resolved.code, 0, resolved.stderr)
  }
)

test(
  'a saved stand build closes only its own debt, once, without changing T181 registration',
  { skip },
  async (t) => {
    const { home, start } = await fixture(t)
    const script = join(home, 'record-build.mjs')
    await writeFile(
      script,
      `
    import assert from 'node:assert/strict'
    import { withResources, withDockerAttempt, updateStandBuild, standBuildOperation } from ${JSON.stringify(new URL('./resources/scope.mjs', import.meta.url).href)}
    import { connect } from ${JSON.stringify(new URL('./resources/store.mjs', import.meta.url).href)}
    import { runBuild, reconcileBuilds } from ${JSON.stringify(new URL('./stand/build-intent.mjs', import.meta.url).href)}
    await withResources('stand-preview', async () => {
      const id = standBuildOperation()
      const db = await connect()
      const row = () => db.prepare('SELECT * FROM operations WHERE id = ?').get(id)
      try {
        await assert.rejects(() => withDockerAttempt(() => { throw Error('opaque') }), /opaque/)
        db.prepare("UPDATE operations SET decision = ? WHERE id = ?").run('{"registration":"fixture","phase":"Docker build"}', id)
        const m = { id:'preview', uuid:'allocation', attempt:'generation', worktree:process.cwd() }
        const refused = { ...m }
        await assert.rejects(() => runBuild(refused, () => assert.fail('lost lease dispatched'), async (draft) => {
          if (draft.builds.at(-1).state === 'pending') throw Error('Stand lease changed')
        }), /Stand lease changed/)
        assert.equal(refused.builds[0].state, 'prepared')
        assert.equal(row().docker, 1)
        assert.equal(JSON.parse(row().decision).standBuild, undefined)
        let saved, saves = 0
        await assert.rejects(() => runBuild(m, async () => assert.equal(row().docker, 2), async (draft) => {
          saved = structuredClone(draft)
          if (++saves === 3) throw Error('lost acknowledgement during save')
        }), /lost acknowledgement/)
        assert.equal(m.builds[0].state, 'pending')
        assert.equal(row().docker, 2)
        await updateStandBuild(id, 'foreign')
        assert.equal(row().docker, 2)
        await reconcileBuilds(saved)
        await reconcileBuilds(saved)
        assert.equal(row().docker, 1)
        assert.deepEqual(JSON.parse(row().decision), { registration:'fixture', phase:'Docker build' })
      } finally { db.close() }
    })
  `
    )
    const result = await start([], { script }).result
    assert.equal(result.code, 0, result.stderr)
  }
)

test('a remaining group cannot publish after its queue owner retires', { skip }, async (t) => {
  const { home, start } = await fixture(t)
  const script = join(home, 'retired-owner.mjs')
  await writeFile(
    script,
    `
      import assert from 'node:assert/strict'
      import { updateStandBuild } from ${JSON.stringify(new URL('./resources/scope.mjs', import.meta.url).href)}
      import { active, connect } from ${JSON.stringify(new URL('./resources/store.mjs', import.meta.url).href)}
      const db = await connect()
      try {
        db.prepare(\`INSERT INTO operations (id, label, project, cwd, pid, time, state, groups)
          VALUES ('op','stand-up','test',?,-1,1,'running',?)\`).run(process.cwd(),JSON.stringify([process.pid]))
        assert.equal(active(db, 'op').docker, 0)
        await assert.rejects(updateStandBuild('op','new-build',true), /owner exited/)
        assert.equal(active(db, 'op').docker, 0)
        assert.equal(active(db, 'op').decision, null)
      } finally { db.close() }
    `
  )
  const result = await start([], { script, detached: true }).result
  assert.equal(result.code, 0, result.stderr)
})

test('queue status identifies only well-formed linked stand builds', { skip }, async (t) => {
  const { home, status, start } = await fixture(t)
  await status()
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(home, '.amcore/resources/queue.sqlite'))
  t.after(() => db.close())
  const insert = db.prepare(`INSERT INTO operations
    (id,label,project,cwd,pid,time,state,docker,decision)
    VALUES (?, 'stand-preview', 'fixture', ?, -1, 1, 'recovering', 1, ?)`)
  const checkoutA = join(home, 'checkout-a')
  const checkoutB = join(home, 'checkout b')
  await mkdir(checkoutA)
  await mkdir(checkoutB)
  const first = randomUUID()
  const second = randomUUID()
  const allocation = randomUUID()
  const generation = randomUUID()
  const linked = (worktree, invocation, stand = 'preview') =>
    JSON.stringify({
      standBuild: JSON.stringify([worktree, stand, allocation, generation, invocation]),
    })
  insert.run('first', checkoutA, linked(checkoutA, first))
  insert.run('second', checkoutA, linked(checkoutB, second))
  insert.run('legacy', home, 'opaque decision')
  insert.run('unknown', home, linked(checkoutB, second, 'unsafe/id'))
  insert.run('unsafe-path', home, linked(checkoutB + '\x1b[2J\n', second))
  insert.run('relative-path', home, linked('checkout-b', second))
  insert.run('unlinked', home, null)
  const detail = await start(['inspect', 'second']).result
  assert.equal(detail.code, 0, detail.stderr)
  assert.ok(detail.stdout.includes(`Stand checkout: ${JSON.stringify(checkoutB)}`))
  assert.ok(
    detail.stdout.includes(
      `Stand UUID: ${allocation} | Stand attempt: ${generation} | Build attempt: ${second}`
    )
  )
  assert.match(detail.stdout, /Pending Docker attempts: 1/)
  const unsafe = await start(['inspect', 'unsafe-path']).result
  assert.equal(unsafe.code, 0, unsafe.stderr)
  assert.doesNotMatch(unsafe.stdout, /Stand UUID/)
  assert.ok(!unsafe.stdout.includes('\x1b'))
  const output = (await status()).split('\n')
  for (const [id, invocation, location] of [
    ['first', first, ''],
    ['second', second, ` | Stand checkout: ${JSON.stringify(checkoutB)}`],
  ]) {
    const line = output.find((entry) => entry.includes(`| ${id} |`))
    assert.ok(line?.includes(` | ${checkoutA} | stand-preview |`), line)
    assert.ok(line.endsWith(`Stand: preview${location} | Build attempt: ${invocation}`), line)
  }
  assert.ok(!output.join('\n').includes('\x1b'))
  for (const id of ['legacy', 'unknown', 'unsafe-path', 'relative-path', 'unlinked']) {
    const line = output.find((entry) => entry.includes(`| ${id} |`))
    assert.ok(line?.endsWith('Docker outcome unconfirmed'), line)
  }
})
