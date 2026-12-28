import { createHash } from 'node:crypto'
import { canonicalStringify } from '../lib/path-algebra-canonical.mjs'
import { readOwner, missing, leaseChildren, recoveryOwner } from './lease-status.mjs'
import { lstat, mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { directory, load, root, stateRoot } from './state.mjs'
import { assertGroupsAbsent, processTable } from './process-groups.mjs'
import { assertSupervisorAbsent } from './process-identity.mjs'

export const localDispatchId = 'local-dispatch'
export const isProductStandId = (id) => /^local-[a-f0-9]{24}(?:-[1-9][0-9]*)?$/.test(id)

export async function configuredTarget({ settings, profile }) {
  const key = canonicalStringify(profile ? { settings, profile } : settings)
  const base = 'local-' + createHash('sha256').update(key).digest('hex').slice(0, 24)
  for (let n = 0; ; n++) {
    const id = n ? `${base}-${n}` : base
    const m = await load(id).catch(missing)
    if (m?.state !== 'purged') return { id, uuid: m?.uuid, attempt: m?.attempt }
  }
}

export async function assertLocalDispatch(id, token, selected) {
  const owner = await readOwner(localDispatchId)
  const parent = processTable().find((row) => row.pid === process.ppid)
  if (
    owner?.operation !== 'up' ||
    owner.token !== token ||
    owner.pid !== parent?.pid ||
    owner.birth !== parent.started ||
    parent.uid !== process.getuid() ||
    !/scripts\/local\.mjs(?: up)?$/.test(parent.command) ||
    id !== (await configuredTarget(selected)).id
  )
    throw new Error('Use pnpm local for the selected dataset')
}

function stat(path) {
  return lstat(path).catch((error) => {
    if (error.code !== 'ENOENT') throw error
  })
}

async function inspectLease(id) {
  const owner = await readOwner(id)
  if (!owner) return
  if (!owner.birth) throw new Error('Incomplete local process identity')
  const processes = processTable()
  assertSupervisorAbsent(owner, processes)
  const childMarker = `--local-dispatch-token ${owner.token}`
  const standEntrypoint = join(root, 'scripts/stand.mjs')
  if (
    processes.some(
      ({ command }) => command.includes(childMarker) || command.includes(standEntrypoint)
    )
  )
    throw new Error('A stand command is still running in this checkout. Wait and retry recovery.')
  assertGroupsAbsent(await leaseChildren(id), processes)
  return async () => {
    await recoveryOwner(id, owner)
    await rm(join(directory(id), 'lease'), { recursive: true })
  }
}

async function recoverUnallocated(id) {
  const dir = directory(id)
  if (!(await lstat(dir)).isDirectory()) throw new Error('Unsafe local stand state')
  if (await stat(join(dir, 'manifest.json'))) return
  const guard = join(dir, 'recovery')
  await mkdir(guard, { mode: 0o700 })
  try {
    // Creation saves a manifest before building any Docker resources.
    if (await stat(join(dir, 'manifest.json'))) return
    const release = await inspectLease(id)
    await release?.()
  } finally {
    await rm(guard, { recursive: true })
  }
}

export async function recoverLocalDispatch() {
  const dir = directory(localDispatchId)
  for (const path of [join(root, '.amcore'), stateRoot, dir]) {
    const state = await stat(path)
    if (!state) {
      console.log('No local dispatcher to recover.')
      return
    }
    if (!state.isDirectory()) throw new Error('Unsafe local dispatcher state')
  }
  const guard = join(dir, 'recovery')
  await mkdir(guard, { mode: 0o700 })
  try {
    const release = await inspectLease(localDispatchId)
    for (const id of (await readdir(stateRoot)).filter(isProductStandId))
      await recoverUnallocated(id)
    await release?.()
    console.log('Local dispatcher recovered. Stand records and datasets are preserved.')
  } finally {
    await rm(guard, { recursive: true })
  }
}
