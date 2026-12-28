import { isDeepStrictEqual } from 'node:util'
import { leaseChildren, recoveryOwner } from './lease-status.mjs'
import { readFile, rm, mkdir, writeFile } from 'node:fs/promises'
import { retireMobileChildren } from './mobile-recovery.mjs'
import { assertNoSurvivors } from './survivors.mjs'
import { directory, load, lease, save, standDirectory } from './state.mjs'
import { cleanup } from './ownership.mjs'
import { assertGroupsAbsent, processTable } from './process-groups.mjs'
import { assertSupervisorAbsent } from './process-identity.mjs'
import { disposeControlSocket } from './control-socket.mjs'
import { verifyRunnerRemoval } from './wrapper-removal.mjs'

export async function recover(id, purge, options = {}) {
  const owner = await recoveryOwner(id, options.owner)
  const guard = `${await standDirectory(id)}/recovery`
  await mkdir(guard, { mode: 0o700 }).catch(() => {
    throw new Error('Recovery already active or interrupted; inspect its owner')
  })
  await writeFile(
    `${guard}/owner.json`,
    JSON.stringify({ pid: process.pid, id, started: new Date().toISOString() }),
    { mode: 0o600 }
  )
  try {
    return await inspectAndRecover(id, purge, options, owner)
  } finally {
    await rm(guard, { recursive: true })
  }
}

async function inspectAndRecover(id, purge, options, owner) {
  const path = `${directory(id)}/lease`
  await recoveryOwner(id, owner)
  assertSupervisorAbsent(owner, processTable())
  const m = await load(id)
  if (options.expected && !isDeepStrictEqual(m, options.expected))
    throw new Error('Stand record changed; retry recovery')
  const recorded = await leaseChildren(id)
  await recoveryOwner(id, owner)
  await retireMobileChildren(m, owner, recorded)
  assertGroupsAbsent(recorded)
  await assertNoSurvivors(m)
  await verifyRunnerRemoval(m)
  await disposeControlSocket(m.controlSocket)
  await preserveRecovery(path, m)
  if (
    !isDeepStrictEqual(m, await load(id)) ||
    !isDeepStrictEqual(recorded, await leaseChildren(id))
  )
    throw new Error('Stand or children changed; retry recovery')
  await recoveryOwner(id, owner)
  await rm(path, { recursive: true })
  const held = await lease(id, 'recovery')
  try {
    const current = await load(id)
    const currentLease = JSON.parse(await readFile(`${path}/owner.json`, 'utf8'))
    if (currentLease.token !== held.token || !isDeepStrictEqual(current, m))
      throw new Error('Stand or lease changed; retry recovery')
    if (m.mocked) {
      delete m.runToken
      delete m.relay
      m.state = purge ? 'purged' : 'stopped'
      await save(m)
    } else {
      await cleanup(m, purge, options)
      delete m.runToken
      delete m.relay
      delete m.controlSocket
      await save(m)
    }
    return m
  } finally {
    await held.release()
  }
}

async function preserveRecovery(path, m) {
  const archive = `${directory(m.id)}/recovery-history/${Date.now()}`
  await mkdir(archive, { recursive: true, mode: 0o700 })
  for (const name of ['owner.json', 'children.json', 'children.json.retired.json']) {
    const content = await readFile(`${path}/${name}`).catch((error) => {
      if (error.code !== 'ENOENT') throw error
    })
    if (content) await writeFile(`${archive}/${name}`, content, { mode: 0o600, flag: 'wx' })
  }
}
