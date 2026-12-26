import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { root } from './state.mjs'

test('cancelling mobile preview never launches or signals an owner after cancellation', async (t) => {
  const cli = fileURLToPath(new URL('../stand.mjs', import.meta.url))
  const owner = {
    pid: 34567,
    token: 'test',
    birth: 'birth',
    operation: 'mobile-preview',
    worktree: root,
  }
  const row = {
    pid: owner.pid,
    pgid: owner.pid,
    uid: process.getuid(),
    started: owner.birth,
    command: `node ${cli} preview --id phone --stand-mobile-owner --profile user`,
  }
  let phase, cancellation, opens, stored, health, signals
  const stop = () => cancellation.abort(new Error('test stopped'))
  const forbidden = t.mock.fn(() => {
    throw new Error('unexpected launch or signal')
  })
  t.mock.method(process, 'kill', (pid, signal) => {
    assert.equal(phase, 'after stop')
    assert.equal(pid, owner.pid)
    assert.equal(signal, 'SIGTERM')
    signals++
  })
  globalThis.mobileOwnerFixture = {
    row,
    settings() {
      if (phase === 'settings') stop()
      return {}
    },
    async open(file) {
      if (file.endsWith('.log')) {
        stop()
        return { fd: 37, async close() {} }
      }
      if (phase === 'log' || phase === 'legacy')
        throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      ++opens
      if (opens === 3 && phase === 'address change') stop()
      if (opens === 4 && phase === 'after stop') {
        stop()
        throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      }
      return {
        async readFile() {
          return JSON.stringify(owner)
        },
        async close() {},
      }
    },
    async load() {
      return stored
    },
    health() {
      health++
      return new Promise(() => {})
    },
    forbidden,
  }
  const fixture = 'globalThis.mobileOwnerFixture'
  const mocks = {
    'node:child_process': `export const spawn=${fixture}.forbidden`,
    'node:fs/promises': `export const open=${fixture}.open;
      export const readFile=${fixture}.forbidden;
      export async function lstat(){return {isDirectory:()=>true,isFile:()=>true}}`,
    './state.mjs': `export const root=${JSON.stringify(root)}, directory=()=>"/tmp";
      export const standDirectory=directory, load=${fixture}.load`,
    './settings-policy.mjs': `export const sourceSettings=${fixture}.settings`,
    './process-groups.mjs': `export const processTable=()=>[${fixture}.row]`,
    './local-watch-status.mjs': 'export const localWatchStatus=()=>"running"',
    './mobile-health.mjs': `export const mobileHealth=${fixture}.health`,
  }
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (context.parentURL?.endsWith('/scripts/stand/mobile-owner.mjs') && name in mocks)
        return {
          url: 'data:text/javascript,' + encodeURIComponent(mocks[name]),
          shortCircuit: true,
        }
      return next(name, context)
    },
  })
  t.after(() => {
    hooks.deregister()
    delete globalThis.mobileOwnerFixture
  })
  const { managedMobilePreview } = await import('./mobile-owner.mjs')
  phase = 'legacy'
  stored = { mobileNames: true, fixtureProfile: 'user', consoleEnabled: true, operatorMfa: false }
  await assert.rejects(
    () =>
      managedMobilePreview(
        'phone',
        [],
        'new',
        'preserve',
        'normal',
        new globalThis.AbortController().signal
      ),
    /fresh preview ID/
  )
  assert.equal(forbidden.mock.callCount(), 0)
  for (phase of ['settings', 'log', 'waiting', 'address change', 'after stop', 'health']) {
    cancellation = new globalThis.AbortController()
    opens = health = signals = 0
    stored = {
      settingsPolicy: 'preserve',
      sourceSettings: {},
      mobilePreview: {
        allPanels: true,
        token: owner.token,
        lane: 'normal',
        address: ['address change', 'after stop'].includes(phase) ? 'old' : 'new',
        ready: phase !== 'waiting',
      },
    }
    const timer =
      ['waiting', 'health'].includes(phase) &&
      delay(20).then(() => {
        stop()
        stop()
      })
    await assert.rejects(
      () => managedMobilePreview('phone', [], 'new', 'preserve', 'normal', cancellation.signal),
      /test stopped|operation was aborted/i,
      phase
    )
    await timer
    assert.equal(forbidden.mock.callCount(), 0, phase)
    assert.equal(signals, phase === 'after stop' ? 1 : 0, phase)
    if (phase === 'health') assert.equal(health, 1)
    if (phase === 'address change') assert.equal(opens, 3)
  }
})
