import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { directory, root, save, load } from './state.mjs'

test('mobile exit recommends recovery only for the same abandoned lease', async (t) => {
  const id = 'mobile-' + randomUUID()
  const dir = directory(id)
  const lease = dir + '/lease'
  const file = lease + '/owner.json'
  const owner = {
    pid: 45678,
    token: 'a',
    birth: 'Mon Jan  1 00:00:00 2024',
    operation: 'mobile-preview',
    worktree: root,
  }
  const signal = new globalThis.AbortController().signal
  const attempts = []
  let phase, child, reads
  globalThis.mobileExit = {
    spawn(_, args) {
      attempts.push(args.slice(1))
      const failure = Object.assign(new Error('private data'), { code: 'EACCES' })
      if (phase === 'throw') throw failure
      child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, unref() {} })
      if (phase === 'error') globalThis.queueMicrotask(() => child.emit('error', failure))
      else {
        mkdirSync(lease)
        if (phase !== 'incomplete') writeFileSync(lease + '/children.json', '[]')
        writeFileSync(file, JSON.stringify(owner))
      }
      return child
    },
    rows() {
      if (++reads === (phase.startsWith('late-') ? 2 : 1)) {
        child.exitCode = 1
        if (phase === 'late-journal') rmSync(lease + '/children.json')
        if (phase === 'late-record') {
          m.attempt = randomUUID()
          writeFileSync(dir + '/manifest.json', JSON.stringify(m))
        }
        if (phase.endsWith('gone')) rmSync(lease, { recursive: true })
        if (phase.endsWith('changed')) writeFileSync(file, JSON.stringify({ ...owner, token: 'b' }))
      }
      return []
    },
  }
  const mocks = {
    'node:child_process': 'export const spawn=globalThis.mobileExit.spawn',
    './process-groups.mjs': 'export const processTable=globalThis.mobileExit.rows',
    'node:timers/promises': 'export async function setTimeout(){}',
  }
  const hook = registerHooks({
    resolve(name, c, next) {
      if (c.parentURL?.endsWith('/stand/mobile-owner.mjs') && name in mocks)
        return {
          url: 'data:text/javascript,' + encodeURIComponent(mocks[name]),
          shortCircuit: true,
        }
      return next(name, c)
    },
  })
  t.after(() => {
    hook.deregister()
    delete globalThis.mobileExit
    rmSync(dir, { recursive: true, force: true })
  })
  const kill = t.mock.method(process, 'kill', () => assert.fail('unexpected signal'))
  const { managedMobilePreview } = await import('./mobile-owner.mjs')
  const m = {
    version: 1,
    id,
    uuid: randomUUID(),
    attempt: randomUUID(),
    purpose: 'preview',
    topology: 'host',
    worktree: root,
    snapshot: dir + '/source-test',
    mobilePreview: { token: owner.token },
  }
  await save(m)
  const run = () =>
    managedMobilePreview({
      id,
      profile: 'passkeys-user',
      lane: 'real-stack',
      address: '192.0.2.1',
      settingsPolicy: 'preserve',
      signal,
      installPreviewCa: true,
    })
  for (phase of [
    'throw',
    'error',
    'gone',
    'kept',
    'changed',
    'late-gone',
    'late-changed',
    'late-record',
    'late-journal',
    'incomplete',
  ]) {
    reads = 0
    await assert.rejects(run, (error) => {
      assert.doesNotMatch(error.message, /private data|ENOENT/)
      if (phase !== 'kept') assert.doesNotMatch(error.message, /recover/)
      if (phase === 'throw' || phase === 'error')
        assert.match(error.message, /EACCES.*mobile-preview.log/)
      if (phase.endsWith('gone')) assert.match(error.message, /exited.*mobile-preview.log/)
      if (phase.endsWith('changed') || phase === 'late-record')
        assert.match(error.message, /changed/)
      if (phase === 'kept') assert.match(error.message, /stand recover --id/)
      if (['incomplete', 'late-journal'].includes(phase))
        assert.match(error.message, /child journal/)
      return true
    })
    assert.deepEqual(await load(id), m)
    const expected =
      `preview --id ${id} --stand-mobile-owner --profile passkeys-user` +
      ' --lane real-stack --settings-policy preserve --mobile-ip 192.0.2.1 --install-preview-ca'
    assert.deepEqual(attempts.splice(0), [expected.split(' ')])
    if (['throw', 'error', 'gone', 'late-gone'].includes(phase))
      assert.equal(existsSync(lease), false)
    else {
      assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {
        ...owner,
        token: phase.endsWith('changed') ? 'b' : 'a',
      })
      rmSync(lease, { recursive: true })
    }
  }
  assert.equal(kill.mock.callCount(), 0)
})
