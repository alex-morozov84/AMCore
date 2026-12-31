import { randomUUID } from 'node:crypto'
import { openaiTmpfs } from './config.mjs'
import { docker } from './docker.mjs'
import { localSql } from './local-sql.mjs'
import { dataAdmission } from './ownership.mjs'
import { directory, load } from './state.mjs'
import { targetProof } from './target-proof.mjs'
import { readKey, setupKey } from './openai-key.mjs'
import { localWatchStatus } from './local-watch-status.mjs'

const mount = '/run/amcore-openai'
// Fixed program. Never return stdin, the file contents, or a child error.
const program = `
const fs = require('node:fs')
const [dir, op, id] = process.argv.slice(1)
if (fs.statfsSync(dir).type !== 0x01021994) process.exit(1)
const path = dir + '/key'
if (op === 'put') {
  const key = fs.readFileSync(0,'utf8')
  if (!key || key.includes('\\n')) process.exit(1)
  fs.writeFileSync(path, id + '\\n' + key, {mode:0o600, flag:'wx'})
} else if (op === 'clear') {
  fs.rmSync(path,{force:true})
} else if (fs.existsSync(path)) {
  const [current, key] = fs.readFileSync(path,'utf8').split('\\n')
  process.stdout.write(current === id && key ? 'match' : 'mismatch')
}`

async function workerFile(m, worker, op, id = '', input) {
  try {
    const args = ['exec', ...(op === 'put' ? ['-i'] : []), worker, 'node', '-e', program]
    return await docker(m, [...args, mount, op, id], { capture: true, input })
  } catch {
    throw new Error('Cannot confirm OpenAI worker file. Disable access or stop this stand.')
  }
}

async function target(m, enabling = false) {
  if (
    m.purpose !== 'preview' ||
    !m.watchExpected ||
    m.mocked ||
    !['preview-verified', 'app-ready'].includes(m.state) ||
    m.model?.services?.worker?.environment?.AMCORE_STAND_UUID !== m.uuid
  )
    throw new Error('Start an interactive managed preview first')
  const proof = targetProof(m)
  const verify = async () => {
    if (targetProof(await load(m.id)) !== proof) throw new Error('Stand changed')
  }
  await verify()
  const containers = await dataAdmission(m, false, verify)
  if (enabling) {
    for (const service of ['worker', 'api', 'web']) {
      const current = containers.find(
        (c) => c.Config.Labels['com.docker.compose.service'] === service
      )
      if (!current?.State.Running || current.State.Health?.Status !== 'healthy')
        throw new Error('OpenAI requires a healthy preview. Check stand diagnostics.')
    }
  }
  const workers = containers.filter(
    (c) => c.Config.Labels['com.docker.compose.service'] === 'worker'
  )
  if (
    workers.length !== 1 ||
    !workers[0].State.Running ||
    workers[0].HostConfig.Tmpfs?.[mount] !== openaiTmpfs
  )
    throw new Error('No unique live OpenAI worker with private tmpfs')
  return workers[0].Id
}

const readId = async (m) =>
  (
    await localSql(m, "SELECT openai_id FROM stand_meta.identity WHERE uuid=:'uuid'", {
      uuid: m.uuid,
    })
  ).trim()

export async function openaiStatus(m) {
  if (!m.model?.services?.worker?.environment?.AMCORE_STAND_UUID) return undefined
  if (['purged', 'stopped'].includes(m.state)) return 'off'
  try {
    const worker = await target(m)
    const id = await readId(m)
    const file = await workerFile(m, worker, 'check', id)
    if (!id && !file) return 'off'
    if (id && file === 'match') return 'enabled (paid calls possible)'
  } catch {
    return 'unknown — verify worker or stop stand'
  }
  return 'incomplete — disable before enabling again'
}

export async function manageOpenai(op, id, keyReader = readKey) {
  if (op === 'setup') return setupKey()
  const m = await load(id)
  return withOpenaiLock(directory(id), () => changeAccess(m, op, keyReader))
}

export async function withOpenaiLock(dir, action) {
  // Separate from the long-lived Watch lease. Process exit releases the lock.
  const { DatabaseSync } = await import('node:sqlite')
  const lock = new DatabaseSync(dir + '/openai-lock.sqlite')
  try {
    try {
      lock.exec('BEGIN IMMEDIATE')
    } catch {
      throw new Error('Cannot lock OpenAI access. Check stand status and retry.')
    }
    return await action()
  } finally {
    lock.close()
  }
}

async function changeAccess(m, op, keyReader) {
  const worker = await target(m, op === 'enable')
  if (op === 'disable') {
    await localSql(m, "UPDATE stand_meta.identity SET openai_id=NULL WHERE uuid=:'uuid'", {
      uuid: m.uuid,
    })
    await workerFile(m, worker, 'clear')
    if ((await openaiStatus(m)) !== 'off')
      throw new Error('OpenAI shutdown unconfirmed. Stop stand.')
    console.log('OpenAI off. In-flight requests can still complete.')
    return
  }
  if (
    op !== 'enable' ||
    process.env.CI ||
    process.env.GITHUB_ACTIONS ||
    localWatchStatus(m) !== 'running' ||
    (m.mobileNames && !m.mobilePreview?.ready) ||
    (m.fixtureProfile && m.state !== 'preview-verified')
  )
    throw new Error('OpenAI requires a ready interactive local preview with Watch')
  if (await readId(m)) throw new Error('Disable OpenAI before enabling again')
  const activation = randomUUID()
  const key = await keyReader().catch(() => {
    throw new Error('Check pnpm stand openai setup and private file permissions')
  })
  await workerFile(m, worker, 'put', activation, key)
  try {
    if ((await target(m, true)) !== worker) throw new Error()
    // Conditional UPDATE serializes competing activations. No shared fixture lock upgrade.
    await localSql(
      m,
      "UPDATE stand_meta.identity SET openai_id=:'activation' WHERE uuid=:'uuid' AND openai_id IS NULL",
      { activation, uuid: m.uuid }
    )
    if (
      (await readId(m)) !== activation ||
      (await workerFile(m, worker, 'check', activation)) !== 'match'
    )
      throw new Error()
  } catch {
    await localSql(
      m,
      "UPDATE stand_meta.identity SET openai_id=NULL WHERE uuid=:'uuid' AND openai_id=:'activation'",
      { activation, uuid: m.uuid }
    )
    throw new Error('OpenAI activation unconfirmed. Disable or stop this stand.')
  }
  console.log(
    'OpenAI enabled for ' +
      m.id +
      '. Paid calls possible. Stopping Watch alone leaves access enabled.'
  )
}
