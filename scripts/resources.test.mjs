import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'

const entry = new URL('./resources.mjs', import.meta.url)
const cli = process.execPath
const skip = !['darwin', 'linux'].includes(process.platform)

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'amcore-resources-test-'))
  await mkdir(join(home, 'fork'))
  t.after(() => rm(home, { recursive: true, force: true }))
  function start(args, extra = {}) {
    const { env: overrides, script = entry.pathname, ...options } = extra
    const env = { ...process.env, HOME: home, GITHUB_ACTIONS: 'false', ...overrides }
    delete env.AMCORE_RESOURCE_MODE
    delete env.AMCORE_RESOURCE_OPERATION
    const child = spawn(cli, [script, ...args], { cwd: home, env, ...options })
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
  return { home, start, eventually, waitFor, status, block, unblock }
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
