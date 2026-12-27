import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { registerHooks } from 'node:module'
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { directory, root, save } from './state.mjs'

test('setup and mail require the same live target through admission and final inspection', async (t) => {
  const id = 'admission-' + randomUUID()
  const dir = directory(id)
  const file = dir + '/lease/owner.json'
  const original = { pid: process.pid, token: 'one', operation: 'preview', worktree: root }
  const owner = async (token) => writeFile(file, JSON.stringify({ ...original, token }))
  const m = {
    id,
    version: 1,
    uuid: randomUUID(),
    attempt: randomUUID(),
    worktree: root,
    snapshot: dir + '/source-test',
    topology: 'host',
    purpose: 'preview',
    fixtureProfile: 'orders',
    productStand: { use: 'preview', capture: true },
    mailCaptureKey: 'a'.repeat(64),
    images: { api: 'pinned' },
    resources: { container: ['api', 'mail-capture'] },
  }
  const to = 'buyer@e2e.amcore.test'
  let stage
  const actions = []
  globalThis.setupTrial = {
    async dataAdmission(_, bootstrap, verify) {
      if (stage === 'admission') await owner('two')
      await verify()
    },
    productSetupRequest(_, use, input) {
      return use === 'preview' && (input.command === 'status' || input.to === to)
    },
    async inspect(_, kind, service) {
      if (stage === 'inspection') await owner('two')
      return {
        Id: service,
        Config: { Labels: { 'com.docker.compose.service': service } },
        HostConfig: {},
        Image: stage === 'image' ? 'wrong' : 'pinned',
      }
    },
    async docker(m, args) {
      actions.push(args[2])
      return JSON.stringify({ exit: 0, output: {}, text: '', html: '' })
    },
  }
  const modules = {
    './ownership.mjs':
      'export const {dataAdmission}=globalThis.setupTrial;export function owned(){}',
    './docker.mjs': 'export const {docker,inspect}=globalThis.setupTrial',
    './product-setup.mjs': 'export const {productSetupRequest}=globalThis.setupTrial',
  }
  const hook = registerHooks({
    resolve(name, c, next) {
      if (name in modules)
        return {
          url: 'data:text/javascript,' + encodeURIComponent(modules[name]),
          shortCircuit: true,
        }
      return next(name, c)
    },
  })
  t.after(async () => {
    hook.deregister()
    delete globalThis.setupTrial
    await rm(dir, { recursive: true, force: true })
  })
  await mkdir(dir + '/lease', { recursive: true })
  await owner('one')
  await save(m)
  const { admitInvocation, endInvocation } = await import('./invocation.mjs')
  const { executeSetupCommand } = await import('./setup-command.mjs')
  const { consumeSetupMail } = await import('./setup-mail-consume.mjs')
  const command = () => executeSetupCommand(m, { command: 'status' })
  const mail = () => consumeSetupMail(m, to.toUpperCase())
  await assert.rejects(admitInvocation(m, 'local'), /lease/)
  await admitInvocation(m, 'preview')
  await command()
  await mail()
  await assert.rejects(consumeSetupMail(m, 'owner@e2e.amcore.test'), /refused/)
  await assert.rejects(executeSetupCommand(m, { command: 'bootstrap' }), /refused/)
  for (const action of [command, mail]) {
    for (stage of ['admission', 'inspection', 'image']) {
      await owner('one')
      await assert.rejects(action, stage === 'image' ? /image/ : /target changed/)
      const after = JSON.parse(await readFile(file))
      assert.equal(after.token, stage === 'image' ? 'one' : 'two')
    }
    await save({ ...m, attempt: randomUUID() })
    const before = await readFile(dir + '/manifest.json')
    await assert.rejects(action, /target changed/)
    assert.deepEqual(await readFile(dir + '/manifest.json'), before)
    await save(m)
  }
  endInvocation(m)
  await assert.rejects(command, /admission/)
  assert.deepEqual(actions, ['api', 'mail-capture'])
})
