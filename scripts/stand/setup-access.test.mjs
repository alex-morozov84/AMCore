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
    async withDockerEngine(_, action) {
      if (stage === 'engine') await owner('two')
      return action(async (args) => {
        actions.push(args[2])
        if (stage === 'consumed') await owner('two')
        return JSON.stringify({ exit: 0, output: {}, text: 'private message', html: '' })
      })
    },
  }
  const modules = {
    './ownership.mjs':
      'export const {dataAdmission}=globalThis.setupTrial;export function owned(){}',
    './docker.mjs': 'export const {withDockerEngine,inspect}=globalThis.setupTrial',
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
    for (stage of ['admission', 'inspection', 'engine', 'image']) {
      await owner('one')
      const hidden = action === mail && ['inspection', 'engine'].includes(stage)
      const failure = hidden ? /Setup mail unavailable/ : /target changed/
      await assert.rejects(action, stage === 'image' ? /image/ : failure)
      const after = JSON.parse(await readFile(file))
      assert.equal(after.token, stage === 'image' ? 'one' : 'two')
    }
    for (const change of [
      { attempt: randomUUID() },
      { state: 'stopped' },
      { watchExpected: true },
    ]) {
      await save({ ...m, ...change })
      const before = await readFile(dir + '/manifest.json')
      await assert.rejects(action, /target changed/)
      assert.deepEqual(await readFile(dir + '/manifest.json'), before)
      await save(m)
    }
  }
  assert.deepEqual(actions, ['api', 'mail-capture'])
  stage = 'consumed'
  await assert.rejects(mail, { message: 'Setup mail unavailable; no message body retained' })
  assert.equal(JSON.parse(await readFile(file)).token, 'two')
  assert.deepEqual(JSON.parse(await readFile(dir + '/manifest.json')), m)
  assert.deepEqual(actions, ['api', 'mail-capture', 'mail-capture'])
  endInvocation(m)
  await assert.rejects(command, /admission/)
  assert.equal(actions.length, 3)
})
