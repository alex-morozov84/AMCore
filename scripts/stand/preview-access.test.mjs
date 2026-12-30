import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sourceSettings } from './settings-policy.mjs'
import { execFileSync, spawnSync } from 'node:child_process'
import { cp, readFile, realpath, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkStandard, standardProfiles } from './preview-access.mjs'
import { root } from './state.mjs'

test('all standard previews respect both product choices including the second passkey account', () => {
  const needsOrg = ['default', 'user', 'organization', 'member-api-keys', 'organization-creation']
  const all = [
    ...needsOrg,
    'organization-roles',
    'organization-establishment',
    'client-ip',
    'account-mfa-ui',
    'product-admin-three-host',
    'product-admin-console-path',
    'notification-work',
    'ai-run-control',
    'scheduled-jobs',
    'integrations',
    'login-diagnostics',
    'support-mail',
    'passkeys-user',
  ]
  const network = ['default', 'user', 'passkeys-user']
  assert.deepEqual(standardProfiles.toSorted(), all.toSorted())
  const modes = ['closed', 'configurable']
  for (const signup of modes)
    for (const creation of modes) {
      const access = { signup: { mode: signup }, organizationCreation: { mode: creation } }
      for (const profile of all)
        for (const mobile of [false, true]) {
          const check = () => checkStandard(profile, mobile, access, true, true)
          if (signup === 'closed') assert.throws(check, /public signup/)
          else if (
            creation === 'closed' &&
            (needsOrg.includes(profile) || (mobile && profile === 'passkeys-user'))
          )
            assert.throws(check, /organization creation/)
          else if (mobile && !network.includes(profile)) assert.throws(check, /desktop/)
          else check()
        }
    }
})

const config = 'packages/shared/src/config'
async function standCopy(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'stand-choice-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const copy = (path) =>
    cp(join(root, path), join(cwd, path), {
      recursive: true,
      filter: (f) => !f.endsWith('.test.mjs'),
    })
  for (const path of ['scripts', config, 'packages/shared/src/constants/locales.ts'])
    await copy(path)
  await symlink(join(root, 'node_modules'), join(cwd, 'node_modules'), 'dir')
  return realpath(cwd)
}

test('incompatible profiles fail in both entrypoints before resource or stand acquisition', async (t) => {
  const cwd = await standCopy(t)
  const write = (path, data) => writeFile(join(cwd, path), data)
  await write(
    'scripts/resources/scope.mjs',
    `const reached=()=>{console.error('REACHED QUEUE');process.exit(98)}
     export {reached as registerGroup, reached as withResources, reached as releaseStandStartup,
       reached as waitForResourcePhase, reached as withDockerAttempt, reached as updateStandBuild,
       reached as standBuildOperation, reached as bypass}`
  )
  const reject = (entry, args, message) => {
    const argv = [`scripts/${entry}.mjs`, ...args]
    const result = spawnSync(process.execPath, argv, { cwd, encoding: 'utf8' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, message)
    assert.equal(existsSync(join(cwd, '.amcore')), false)
  }
  const access = config + '/product-access.json'
  const closed = { mode: 'closed', reason: 'test' }
  await write(access, JSON.stringify({ signup: closed, organizationCreation: closed }))
  reject('stand', ['preview', '--profile', 'passkeys-user'], /public signup/)
  reject('stand', ['preview', '--profile', 'user', '--profile', 'user'], /Repeated/)
  reject('stand', ['preview', '--profile=default'], /Invalid/)
  reject('stand', ['preview', '--profile', ''], /empty/)
  reject('stand', ['preview', '--profile', 'unregistered'], /unavailable/)
  await write(
    'scripts/stand/product-preview.mjs',
    "export const localProfile='missing', productProfiles=new Map()"
  )
  reject('local', [], /unavailable/)
  const configurable = { mode: 'configurable' }
  await write(access, JSON.stringify({ signup: configurable, organizationCreation: closed }))
  reject('stand', ['preview'], /organization creation/)
  await write(access, JSON.stringify({ signup: configurable, organizationCreation: configurable }))
  const shared = 'apps/web/node_modules/@amcore/shared'
  await mkdir(join(cwd, shared), { recursive: true })
  await write(
    shared + '/package.json',
    JSON.stringify({ exports: { import: './index.js', require: './index.cjs' } })
  )
  await write(shared + '/index.js', 'export {}')
  reject('stand', ['preview'], /pnpm --filter @amcore\/shared build/)
})

test('stand reuse checks the retained policy before waiting and the admitted copy before boot', async (t) => {
  const cwd = await standCopy(t)
  const dir = join(cwd, '.amcore/stands/kept')
  const snapshot = join(dir, 'source-first')
  const policyFile = config + '/product-access.json'
  const source = join(cwd, policyFile)
  const saved = join(snapshot, policyFile)
  const manifest = join(dir, 'manifest.json')
  const open = { mode: 'configurable' }
  const closed = { mode: 'closed', reason: 'invitation only' }
  const policies = (signup = open, organizationCreation = open) =>
    JSON.stringify({ signup, organizationCreation })
  const m = {
    id: 'kept',
    version: 1,
    uuid: randomUUID(),
    attempt: randomUUID(),
    purpose: 'preview',
    worktree: cwd,
    snapshot,
    topology: 'path',
    state: 'stopped',
    settingsPolicy: 'variant',
  }
  await mkdir(join(snapshot, config), { recursive: true })
  await writeFile(source, policies())
  const pathMode = (file, alias) =>
    writeFile(join(cwd, config, file), JSON.stringify({ mode: 'path', version: 1, alias }))
  await pathMode('product-admin.json', 'manage')
  await pathMode('admin-console.json', 'admin')
  m.sourceSettings = await sourceSettings(cwd)
  await writeFile(join(cwd, '.gitignore'), '/scripts/\n/node_modules/\n/.amcore/\n')
  execFileSync('git', ['init', '-q'], { cwd })
  await writeFile(
    join(cwd, 'probe.mjs'),
    `
    import {registerHooks} from 'node:module'
    const effects = {
      './resources/scope.mjs':"export function registerGroup(){};export const releaseStandStartup=registerGroup; export function withResources(_,run){console.log('queue');globalThis.swap();return run()}",
      './stand/ownership.mjs':"export function cleanup(_,purge){console.log('cleanup',purge)} export function dataAdmission(){globalThis.change()}",
      './stand/build-intent.mjs':"export function reconcileBuilds(){console.log('reconcile')} export function assertBuildsResolved(){} export function assertNoPendingBuild(){}",
      './stand/boot.mjs':"export function boot(){throw Error('boot reached')}",
    }
    import {writeFileSync} from 'node:fs'
    globalThis.swap=()=>{if(process.env.STAGE==='swap')writeFileSync(${JSON.stringify(manifest)},process.env.REPLACEMENT)}
    globalThis.change=()=>writeFileSync(${JSON.stringify(source)},${JSON.stringify(policies(closed))})
    registerHooks({ resolve(name,ctx,next) {
      if(ctx.parentURL?.endsWith('/scripts/stand.mjs') && Object.hasOwn(effects,name))
        return {url:'data:text/javascript,'+encodeURIComponent(effects[name]), shortCircuit:true}
      return next(name,ctx)
    }})
  `
  )
  async function check(error, trace = '', stage = '') {
    const next = JSON.stringify({ ...m, attempt: randomUUID() })
    await writeFile(manifest, JSON.stringify(m))
    const action = m.purpose === 'preview' ? 'up' : 'e2e'
    const cli = ['--import', './probe.mjs', 'scripts/stand.mjs']
    const args = [...cli, action, '--id', m.id, '--settings-policy', m.settingsPolicy]
    const result = spawnSync(process.execPath, args, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, STAGE: stage, REPLACEMENT: next },
    })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, error)
    assert.equal(result.stdout.trim(), trace)
    assert.equal(existsSync(join(dir, 'lease')), false)
    if (!trace.includes('cleanup') && !trace.includes('reconcile'))
      assert.equal(await readFile(manifest, 'utf8'), stage === 'swap' ? next : JSON.stringify(m))
  }
  for (const mode of ['preserve', 'variant']) {
    m.settingsPolicy = mode
    for (const input of [null, '{', '{}', policies(closed), policies(open, closed)]) {
      if (input) await writeFile(saved, input)
      else await rm(saved, { force: true })
      await check(/Stand access changed/)
    }
    await writeFile(saved, policies())
    for (const input of [policies(closed), policies(open, closed)]) {
      await writeFile(source, input)
      await check(/Stand access changed/)
    }
    await writeFile(saved, policies(open, { ...closed, reason: 'other' }))
    await check(/Stand access changed/)
    await writeFile(source, '{')
    await check(/product-access\.json: not JSON/)
    await writeFile(source, policies())
  }
  await rm(saved)
  await symlink(source, saved)
  await check(/access/i)
  await rm(saved)
  await writeFile(saved, JSON.stringify({ organizationCreation: open, signup: open }))
  await check(/allocation changed/, 'queue', 'swap')
  m.state = 'app-ready'
  for (const purpose of ['preview', 'e2e']) {
    m.purpose = purpose
    await writeFile(source, policies())
    await check(/access/i, 'queue')
  }
  await writeFile(source, policies())
  m.state = 'stopped'
  await check(/boot reached/, 'queue\ncleanup true')
  m.purpose = 'preview'
  await check(/boot reached/, 'queue\nreconcile')
})

test('local refuses its own pending build before queuing or stopping a different dataset', () => {
  const script = `
    import {registerHooks} from 'node:module'
    const selected = 'local-'+'a'.repeat(24)
    const other = 'local-'+'b'.repeat(24)
    const mocks = {
      './stand/preview-access.mjs':'export function selection(){} export function confirmSelection(){}',
      './stand/local-dispatch.mjs':"export const localDispatchId='local-dispatch';export function configuredTarget(){return {id:'"+selected+"', uuid:'same'}} export const isProductStandId=()=>true",
      './stand/state.mjs':\`
        export const root=process.cwd(),stateRoot=root
        export async function lease(){return {token:'test',release(){}}}
        export async function load(id){
          const state = process.env.PHASE==='late' && !globalThis.admitted ? 'settled' :
            process.env.PHASE==='prepared' ? 'prepared' : 'pending'
          const builds = id==='\${selected}' ? [{state,invocation:'my-build'}] : []
          return {id, uuid:'same', state:'app-ready',builds}
        }
      \`,
      'node:fs/promises':"export const readdir=async()=>['"+other+"','"+selected+"']",
      './stand/process.mjs':\`
        export const children=new Set()
        export function signalLeader(){}
        export function setJournal(){}
        export function run(_,args){console.log(args[1],args[3])}
      \`,
      './stand/docker.mjs':"export function engine(){} export function docker(){return ''}",
      './lib/console-edge.mjs':'export function consoleEdgeFiles(){}',
      './lib/product-admin-edge.mjs':'export function productAdminEdgeFiles(){}',
      './resources/scope.mjs':"export function withResources(_,run){console.log('queue');globalThis.admitted=true;return run()}",
    }
    registerHooks({ resolve(name,ctx,next) {
      if(ctx.parentURL?.endsWith('/scripts/local.mjs') && Object.hasOwn(mocks,name))
        return {url:'data:text/javascript,'+encodeURIComponent(mocks[name]),shortCircuit:true}
      return next(name,ctx)
    }})
    await import('./scripts/local.mjs')
  `
  for (const phase of ['early', 'late', 'prepared']) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, PHASE: phase },
    })
    if (phase === 'prepared') {
      assert.equal(result.status, 0, result.stderr)
      assert.match(result.stdout, /down local-b+\nup local-a+/)
    } else {
      assert.equal(result.status, 1, result.stderr + result.stdout)
      assert.match(result.stderr, /my-build.*pnpm resources/)
      assert.equal(result.stdout.includes('queue'), phase === 'late')
      assert.doesNotMatch(result.stdout, /(?:down|up) local-/)
    }
  }
})

test('mobile recovery cannot queue its own restart behind an unresolved build', () => {
  const script = `
    import { registerHooks } from 'node:module'
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    const mocks = {
      './stand/lease-status.mjs': 'export function recoveryOwner(){} export function missing(){}',
      './stand/state.mjs': 'export * from "${new URL('./state.mjs', import.meta.url)}";export const load=()=>({mobilePreview:{address:"192.168.1.1"}})',
      './stand/mobile-preview.mjs': 'export function assertMobileInterface(){} export function startMobilePreview(){}',
      './stand/preview-access.mjs': 'export const standardFixtures=[];export const selection=async()=>({})',
      './stand/recovery.mjs': 'export const recover=id=>({id,builds:[{state:"pending",invocation:"still-open"}]})',
      './resources/scope.mjs': 'export function registerGroup(){} export const releaseStandStartup=registerGroup; export function withResources(){throw Error("restart queued")}',
    }
    registerHooks({ resolve(name,ctx,next) {
      if(ctx.parentURL?.endsWith('/scripts/stand.mjs') && Object.hasOwn(mocks,name))
        return {url:'data:text/javascript,'+encodeURIComponent(mocks[name]),shortCircuit:true}
      return next(name,ctx)
    }})
    process.argv = [process.execPath, 'stand.mjs', 'recover', '--id', 'mobile']
    await import('./scripts/stand.mjs')
  `
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /still-open.*pnpm resources/)
  assert.doesNotMatch(result.stderr, /restart queued/)
})
