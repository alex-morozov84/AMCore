import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { diagnose, observation } from './diagnostics.mjs'
import { portalProbe } from './mobile-health.mjs'
import { standHostnames } from './hostnames.mjs'
import { root } from './state.mjs'

const engine = { context: 'test', endpoint: 'unix:///test' }
const m = {
  id: 'example',
  uuid: '12345678-2222-4444-8888-111111111111',
  attempt: 'one',
  project: 'example',
  worktree: '/test',
  snapshot: '/test/source',
  services: ['web'],
  engine,
  purpose: 'preview',
  topology: 'host',
  ports: { tls: 33001 },
  localePrefix: '',
}
m.origins = { product: `https://${standHostnames(m).product}:33001` }
const Id = 'a'.repeat(64)
const container = {
  Id,
  HostConfig: { NetworkMode: 'bridge' },
  RestartCount: 2,
  Labels: {
    'org.amcore.stand': m.uuid,
    'org.amcore.attempt': m.attempt,
    'org.amcore.worktree': m.worktree,
    'com.docker.compose.service': 'web',
    'com.docker.compose.project': m.project,
    'com.docker.compose.container-number': '1',
    'com.docker.compose.project.working_dir': m.snapshot,
  },
  State: { Status: 'running' },
}

test('stand diagnostics only confirm OOM on a stopped container with Docker evidence', () => {
  for (const [Status, OOMKilled, ExitCode, confirmed] of [
    ['exited', true, 0, true],
    ['exited', false, 137, false],
    ['running', true, 0, false],
    ['exited', undefined, 137, false],
  ]) {
    const row = observation({ ...container, State: { Status, OOMKilled, ExitCode } }, [m], engine)
    assert.equal(row.confirmedOomExit, confirmed)
    assert.equal(row.oomKilled, OOMKilled ?? null)
    assert.equal(row.id, m.id)
    assert.equal(row.restarts, 2)
  }
  for (const record of [
    { ...m, worktree: '/other' },
    { ...m, attempt: 'old' },
    { ...m, snapshot: '/other' },
    { ...m, engine: {} },
  ]) {
    assert.equal(observation(container, [record], engine).verified, false)
  }
})

test('stand diagnostics preserve partial inspect and never sample every Docker container', async () => {
  for (const usage of ['0B / 0B', '0B / 8GiB', undefined]) {
    const calls = []
    const report = await diagnose(
      'missing-t170-fixture',
      async (_command, args, options) => {
        calls.push(args[2])
        if (args[2] === 'ps') return usage ? Id + '\n' + 'b'.repeat(64) : ''
        if (args[2] === 'container') {
          options.onOutput(JSON.stringify(container) + '\n', 'stdout')
          throw new Error('one container disappeared')
        }
        assert.equal(args.at(-1), Id)
        return Id + ' ' + usage
      },
      async () => engine,
      { readdir: async () => [] }
    )
    assert.deepEqual(calls, usage ? ['ps', 'container', 'stats'] : ['ps'])
    if (usage) {
      assert.ok(report.errors.includes('Incomplete container inspection'))
      assert.equal(report.containers[0].memory, usage.endsWith('/ 0B') ? null : usage)
    }
  }
})

test('stand diagnostics never follow a foreign login target', async () => {
  const ready = async () => [{ address: '127.0.0.1' }]
  for (const localePrefix of ['', '/ru']) {
    const result = await portalProbe(
      { ...m, localePrefix },
      async (_m, address, url, limit) => {
        assert.equal(address, '127.0.0.1')
        assert.equal(url.origin, m.origins.product)
        assert.equal(limit, 15000)
        return 502
      },
      ready
    )
    assert.equal(result.https, 502)
    assert.equal(result.name, 'ready')
  }
  for (const bad of [
    { localePrefix: '//other' },
    { origins: { product: 'https://other' } },
    { ports: { tls: 32001 } },
  ]) {
    await assert.rejects(
      portalProbe({ ...m, ...bad }, async () => 200, ready),
      /Invalid preview target/
    )
  }
  assert.equal((await portalProbe({ ...m, topology: 'path' })).https, 'not-applicable')
})

test('stand diagnostics require one explicit ID before dispatch', () => {
  for (const args of [
    ['status'],
    ['status', '--id', ''],
    ['status', '--id', 'a', '--id', 'b'],
    ['up', '--id', 'invalid.fixture'],
  ]) {
    const r = spawnSync(process.execPath, ['scripts/stand.mjs', ...args, '--diagnostics'], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /Use pnpm stand status/)
  }
})

test('stand diagnostics distinguish a late response from a timeout', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  for (const [code, elapsed, late] of [
    [200, 5200, false],
    [200, 9000, true],
    ['timeout', 15000, false],
  ]) {
    const result = await portalProbe(
      m,
      async () => {
        now += elapsed
        return code
      },
      async () => []
    )
    assert.equal(result.https, code)
    assert.equal(result.elapsedMs, elapsed)
    assert.equal(result.lateResponse, late)
    assert.equal(result.name, 'different-address')
  }
})

test('stand diagnostics separate stored mobile readiness from a stopped preview', async () => {
  const stopped = { ...m, state: 'stopped', mobileNames: true, mobilePreview: { ready: true } }
  stopped.origins = { product: `https://${standHostnames(stopped).product}:33001` }
  const r = await diagnose(
    m.id,
    async () => '',
    async () => engine,
    { readdir: async () => [m.id], load: async () => stopped }
  )
  assert.equal(r.stands[0].lastStage, 'stopped')
  assert.equal(r.recordedMobileReady, true)
  assert.equal('mobileReady' in r, false)
  assert.equal(r.portal.https, 'interface-unavailable')
})

test('stand diagnostics keep HTTPS 200 when the name lookup times out', async () => {
  const r = await portalProbe(
    m,
    async () => 200,
    async () => new Promise(() => {})
  )
  assert.equal(r.name, 'timeout')
  assert.equal(r.https, 200)
  assert.equal(r.lateResponse, false)
})
