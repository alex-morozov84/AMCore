import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { directory, load, root, standDirectory } from './state.mjs'

export const missing = (e) => {
  if (e.code !== 'ENOENT') throw e
}

async function leaseFile(id, name) {
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  const file = await open(`${directory(id)}/lease/${name}.json`, flags)
  try {
    if (!(await file.stat()).isFile()) throw new Error('Unsafe lease file')
    return JSON.parse(await file.readFile('utf8'))
  } finally {
    await file.close()
  }
}

export async function readOwner(id, starting = false) {
  const dir = await standDirectory(id).catch(missing)
  const lease = dir && (await lstat(`${dir}/lease`).catch(missing))
  if (!lease) return
  if (!lease.isDirectory()) throw new Error('Unsafe stand lease')
  const owner = await leaseFile(id, 'owner').catch(async (error) => {
    if (error.code === 'ENOENT') {
      if (!(await lstat(`${dir}/lease`).catch(missing))) return
      if (starting) return null // The worker publishes owner.json last.
    }
    throw new Error('Incomplete or unreadable stand lease')
  })
  if (owner === undefined || (starting && owner === null)) return owner
  if (!Number.isInteger(owner?.pid) || owner.pid <= 1 || owner.worktree !== root)
    throw new Error('Incomplete recovery identity')
  const { birth, token } = owner
  const lstart =
    /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) ( [1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d \d{4}$/
  const valid = birth === undefined || (typeof birth === 'string' && lstart.test(birth))
  if (!valid || typeof token !== 'string' || !token.trim())
    throw new Error('Invalid stand owner identity')
  return owner
}

export async function recoveryOwner(id, expected) {
  const owner = await readOwner(id)
  if (!owner) {
    const advice = (await load(id).catch(missing))
      ? `Run pnpm stand status --id ${id} --diagnostics`
      : `Inspect ${directory(id)}/mobile-preview.log`
    throw new Error(`No lease for stand ${id}. ${advice}`)
  }
  if (expected && !isDeepStrictEqual(owner, expected))
    throw new Error('Stand lease changed. Inspect status')
  return owner
}

export async function leaseChildren(id) {
  const children = await leaseFile(id, 'children').catch(() => undefined)
  if (!Array.isArray(children)) throw new Error('Incomplete or unreadable child journal')
  return children
}
