import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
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
    return { child, result, exited }
  }
  async function eventually(check) {
    for (let attempt = 0; attempt < 90; attempt++) {
      if (await check()) return
      await delay(50)
    }
    assert.fail('Timed out waiting for resource fixture')
  }
  async function waitFor(name) {
    await eventually(() =>
      access(join(home, name)).then(
        () => true,
        () => false
      )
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
