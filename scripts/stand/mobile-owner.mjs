import { fullPreview } from './operator-mfa.mjs'
import { printPreviewAddresses } from './preview-addresses.mjs'
import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { open, lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { aborted, isDeepStrictEqual } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { directory, load, standDirectory, root } from './state.mjs'
import { sourceSettings } from './settings-policy.mjs'
import { processTable } from './process-groups.mjs'
import { mobileHealth } from './mobile-health.mjs'
import { DEMO_EMAILS, DEMO_PASSWORD } from './demo-credentials.mjs'
import { localWatchStatus } from './local-watch-status.mjs'

const cli = join(root, 'scripts/stand.mjs')
const workerFlag = '--stand-mobile-owner'
const worker = process.argv[5] === workerFlag

export { worker as isMobileOwner }

async function readOwner(id) {
  try {
    const dir = await standDirectory(id)
    const lease = await lstat(join(dir, 'lease'))
    if (!lease.isDirectory()) throw new Error('Unsafe mobile preview lease')
    const path = join(dir, 'lease/owner.json')
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      return JSON.parse(await file.readFile('utf8'))
    } finally {
      await file.close()
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

function verifiedOwner(owner, id) {
  if (!owner) return
  if (
    owner?.operation !== 'mobile-preview' ||
    owner.worktree !== root ||
    !owner.birth ||
    !owner.token
  )
    return
  const row = processTable().find(({ pid }) => pid === owner.pid)
  if (row?.uid !== process.getuid() || row.started !== owner.birth || row.pgid !== row.pid) return
  const invocation = ` ${cli} preview --id ${id} ${workerFlag} `
  if (row.command.includes(invocation)) return row
}

export async function stopMobileOwner(id, signal) {
  signal?.throwIfAborted()
  const owner = await readOwner(id)
  const row = verifiedOwner(owner, id)
  if (!row) return false
  const manifest = await load(id).catch(missing)
  const confirmed = await readOwner(id)
  if (confirmed?.token !== owner.token || verifiedOwner(confirmed, id)?.pid !== row.pid)
    throw new Error('Mobile preview owner changed; retry down')
  const stopped = { token: owner.token, uuid: manifest?.uuid, attempt: manifest?.attempt }
  signal?.throwIfAborted()
  process.kill(row.pid, 'SIGTERM')
  let deadline = Date.now() + 30000
  let announced = false
  for (;;) {
    signal?.throwIfAborted()
    const current = await readOwner(id)
    if (!current) return stopped
    if (current.token !== owner.token) throw new Error('Mobile preview owner changed; retry down')
    if (!verifiedOwner(owner, id)) {
      if (!(await readOwner(id))) return stopped
      break
    }
    if (Date.now() >= deadline) {
      const journal = await readFile(join(directory(id), 'lease/children.json'), 'utf8').catch(
        missing
      )
      if (!journal || !JSON.parse(journal).some((child) => child.draining && !child.closed)) break
      if (!announced) console.error(`Stand ${id}: waiting for the active build to finish`)
      announced = true
      deadline = Date.now() + 30000
    }
    await delay(250, undefined, { signal })
  }
  throw new Error('Mobile preview did not release its lease; inspect status and recover')
}

async function startOwner(id, options, signal) {
  await standDirectory(id, true)
  const path = join(directory(id), 'mobile-preview.log')
  const log = await open(
    path,
    constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW,
    0o600
  )
  try {
    signal.throwIfAborted()
    const child = spawn(process.execPath, [cli, 'preview', '--id', id, workerFlag, ...options], {
      cwd: root,
      detached: true,
      stdio: ['ignore', log.fd, log.fd],
    })
    child.unref()
    return child
  } finally {
    await log.close()
  }
}

function printReady(m) {
  const dir = directory(m.id)
  console.warn(
    'Trusted networks only. Anyone with the demo password can change demo organization data.'
  )
  printPreviewAddresses(m)
  if (m.consoleEnabled) console.log(`SUPER_ADMIN: ${DEMO_EMAILS.SUPER_ADMIN} / ${DEMO_PASSWORD}`)
  console.log(`USER: ${DEMO_EMAILS.USER} / ${DEMO_PASSWORD}`)
  console.log(`Android CA: ${join(dir, 'amcore-preview-ca.cer')}`)
  console.log(`iPhone CA profile: ${join(dir, 'amcore-preview-ca.mobileconfig')}`)
  console.log(`Log: ${join(dir, 'mobile-preview.log')}`)
}

export async function managedMobilePreview(id, options, address, settingsPolicy, lane, signal) {
  signal.throwIfAborted()
  await standDirectory(id, true)
  const hint = `Run pnpm stand status --id ${id} --diagnostics`
  const settings = await sourceSettings(root)
  let child
  let spawnError
  for (let attempt = 0; attempt < 1200; attempt++) {
    signal.throwIfAborted()
    const owner = await readOwner(id)
    if (owner && verifiedOwner(owner, id)) {
      const m = await load(id).catch(missing)
      if (m?.mobilePreview?.token === owner.token) {
        if (
          !m.mobilePreview.allPanels ||
          (options.includes('--profile') &&
            options[options.indexOf('--profile') + 1] !== m.fixtureProfile) ||
          m.settingsPolicy !== settingsPolicy ||
          m.mobilePreview.lane !== lane ||
          !isDeepStrictEqual(m.sourceSettings, settings)
        )
          throw new Error('Running mobile preview uses different settings')
        if (m.mobilePreview.ready && m.mobilePreview.address !== address) {
          await stopMobileOwner(id, signal)
          child = undefined
          continue
        }
        if (
          m.mobilePreview.address === address &&
          m.mobilePreview.ready &&
          localWatchStatus(m) === 'running'
        ) {
          const health = await Promise.race([mobileHealth(m, false, signal), aborted(signal, m)])
          signal.throwIfAborted()
          if ((await readOwner(id))?.token !== owner.token) continue
          signal.throwIfAborted()
          if (health.https === 200 && health.name === 'ready') {
            printReady(m)
            return
          }
          throw new Error(
            `Mobile preview unavailable: ${JSON.stringify(health)}${health.https === 'timeout' ? `. ${hint}` : ''}`
          )
        }
      }
    } else if (!child && !owner) {
      const recorded = await load(id).catch(missing)
      if (recorded) fullPreview(recorded)
      child = await startOwner(id, options, signal)
      child.once('error', (error) => {
        spawnError = error
      })
    } else if (owner && !verifiedOwner(owner, id)) {
      throw new Error(`Stand ${id} busy or interrupted; inspect status and recover explicitly`)
    } else if (spawnError || child?.exitCode !== null || child?.signalCode !== null) {
      if (!(await lstat(join(directory(id), 'lease')).catch(missing)))
        throw (
          spawnError ??
          new Error(`Mobile preview exited; inspect ${directory(id)}/mobile-preview.log`)
        )
    }
    await delay(500, undefined, { signal })
  }
  throw new Error(
    `Mobile preview readiness timed out. Startup may still be running. ${hint}. Inspect ${directory(id)}/mobile-preview.log`
  )
}

function missing(error) {
  if (error.code !== 'ENOENT') throw error
}
