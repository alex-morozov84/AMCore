import { confirmSelection, productModule } from './preview-access.mjs'
import { fullPreview } from './operator-mfa.mjs'
import { printPreviewAddresses } from './preview-addresses.mjs'
import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { readOwner, leaseChildren, missing } from './lease-status.mjs'
import { assertSupervisorAbsent } from './process-identity.mjs'
import { open } from 'node:fs/promises'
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

function verifiedOwner(owner, id) {
  if (owner?.operation !== 'mobile-preview' || !owner.birth) return
  const row = processTable().find(({ pid }) => pid === owner.pid)
  if (row?.uid !== process.getuid() || row.started !== owner.birth || row.pgid !== row.pid) return
  const invocation = ` ${cli} preview --id ${id} ${workerFlag} `
  if (row.command.includes(invocation)) return row
}

async function interrupted(id, owner, child) {
  const log = `Inspect ${directory(id)}/mobile-preview.log`
  const sameOwner = (record) => isDeepStrictEqual(owner, record)
  const current = await readOwner(id)
  if (owner?.operation === 'mobile-preview' && owner.birth && sameOwner(current)) {
    const m = await load(id).catch(missing)
    try {
      assertSupervisorAbsent(owner, processTable())
    } catch {
      throw new Error(`Cannot confirm owner exit. Inspect status. ${log}`)
    }
    if (m?.mobilePreview?.token === owner.token && sameOwner(await readOwner(id))) {
      await leaseChildren(id)
      if (!isDeepStrictEqual(m, await load(id).catch(missing)) || !sameOwner(await readOwner(id)))
        throw new Error('Stand record changed. Inspect status')
      throw new Error(
        `Stand interrupted. Inspect status and run pnpm stand recover --id ${id}. ${log}`
      )
    }
  }
  if (!current || !(await readOwner(id)))
    throw new Error(
      `Mobile preview exited (${child?.exitCode ?? child?.signalCode ?? 'owner gone'}). ${log}`
    )
  throw new Error(`Stand ${id} busy or owner changed. Inspect status. ${log}`)
}

export async function stopMobileOwner(id, signal, expected) {
  signal?.throwIfAborted()
  const owner = await readOwner(id)
  const row = verifiedOwner(owner, id)
  if (expected && (!row || !isDeepStrictEqual(owner, expected.owner)))
    throw new Error('Mobile preview owner changed. Inspect status')
  if (!row) return false
  const manifest = await load(id).catch(missing)
  const confirmed = await readOwner(id)
  if (
    !isDeepStrictEqual(owner, confirmed) ||
    verifiedOwner(confirmed, id)?.pid !== row.pid ||
    (expected && !isDeepStrictEqual(expected.m, manifest))
  )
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
      return interrupted(id, owner)
    }
    if (Date.now() >= deadline) {
      const journal = await leaseChildren(id)
      if (!journal.some((child) => child.draining && !child.closed)) break
      if (!announced) console.error(`Stand ${id}: waiting for the active build to finish`)
      announced = true
      deadline = Date.now() + 30000
    }
    await delay(250, undefined, { signal })
  }
  throw new Error('Mobile preview did not release its lease. Inspect status')
}

async function startOwner(request, onError) {
  const { id, profile, lane, address, settingsPolicy, signal } = request
  const options = ['--profile', profile, '--lane', lane, '--settings-policy', settingsPolicy]
  options.push('--mobile-ip', address)
  if (request.installPreviewCa) options.push('--install-preview-ca')
  const path = join(directory(id), 'mobile-preview.log')
  const log = await open(
    path,
    constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW,
    0o600
  )
  const failed = (error) =>
    new Error(
      `Mobile preview spawn failed (${/^E[A-Z0-9]{1,20}$/.test(error.code) ? error.code : 'unknown'}). Inspect ${path}`
    )
  try {
    signal.throwIfAborted()
    const child = spawn(process.execPath, [cli, 'preview', '--id', id, workerFlag, ...options], {
      cwd: root,
      detached: true,
      stdio: ['ignore', log.fd, log.fd],
    })
    child.once('error', (error) => onError(failed(error)))
    child.unref()
    return child
  } catch (error) {
    signal.throwIfAborted()
    throw failed(error)
  } finally {
    await log.close()
  }
}

async function printReady(m) {
  const dir = directory(m.id)
  console.warn(
    'Trusted networks only. Anyone with the demo password can change demo organization data.'
  )
  if (m.productStand)
    await (await productModule()).productProfiles.get(m.fixtureProfile).printMobile(m)
  else {
    printPreviewAddresses(m)
    if (m.consoleEnabled) console.log(`SUPER_ADMIN: ${DEMO_EMAILS.SUPER_ADMIN} / ${DEMO_PASSWORD}`)
    console.log(`USER: ${DEMO_EMAILS.USER} / ${DEMO_PASSWORD}`)
  }
  console.log(`Android CA: ${join(dir, 'amcore-preview-ca.cer')}`)
  console.log(`iPhone CA profile: ${join(dir, 'amcore-preview-ca.mobileconfig')}`)
  console.log(`Log: ${join(dir, 'mobile-preview.log')}`)
}

export async function managedMobilePreview(request) {
  const { id, profile, address, settingsPolicy, lane, signal } = request
  signal.throwIfAborted()
  await standDirectory(id, true)
  const hint = `Run pnpm stand status --id ${id} --diagnostics`
  const settings = await sourceSettings(root)
  let child, spawnError
  for (let attempt = 0; attempt < 1200; attempt++) {
    signal.throwIfAborted()
    if (spawnError) throw spawnError
    const running = child && child.exitCode === null && child.signalCode === null
    const owner = await readOwner(id, running)
    if (owner && verifiedOwner(owner, id)) {
      const m = await load(id).catch(missing)
      if (m?.mobilePreview?.token === owner.token) {
        if (
          !m.mobilePreview.allPanels ||
          profile !== (m.fixtureProfile ?? 'default') ||
          m.settingsPolicy !== settingsPolicy ||
          m.mobilePreview.lane !== lane ||
          !isDeepStrictEqual(m.sourceSettings, settings)
        )
          throw new Error('Running mobile preview uses different settings')
        if (request.selected) await confirmSelection(request.request, request.selected, m)
        if (m.mobilePreview.ready && m.mobilePreview.address !== address) {
          await stopMobileOwner(id, signal, { owner, m })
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
          if (request.selected) await confirmSelection(request.request, request.selected, m)
          if (
            !isDeepStrictEqual(await load(id), m) ||
            !isDeepStrictEqual(await readOwner(id), owner) ||
            !verifiedOwner(owner, id)
          )
            throw new Error('Mobile preview changed during readiness check. Inspect status')
          signal.throwIfAborted()
          if (health.https === 200 && health.name === 'ready') {
            return printReady(m)
          }
          throw new Error(
            `Mobile preview unavailable: ${JSON.stringify(health)}${health.https === 'timeout' ? `. ${hint}` : ''}`
          )
        }
      }
    } else if (!child && !owner) {
      const recorded = await load(id).catch(missing)
      if (recorded) fullPreview(recorded)
      child = await startOwner(request, (error) => {
        spawnError = error
      })
    } else if (owner || !running) return interrupted(id, owner, child)
    await delay(500, undefined, { signal })
  }
  throw new Error(
    `Mobile preview readiness timed out. Startup may still be running. ${hint}. Inspect ${directory(id)}/mobile-preview.log`
  )
}
