import { label, labels, builtServices } from './config.mjs'
import { orderedInspection } from './resource-census.mjs'
import { assertUnreferenced } from './image-consumers.mjs'

const fullId = /^sha256:[0-9a-f]{64}$/
const gone = (error) => /no such (image|object)|not found/i.test(error.stderr ?? error.message)
const lines = (output) =>
  output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

// Physical ownership proof for one built image: the full ownership tuple (which only this
// stand's generated override writes), a Compose project label that matches if present, and
// references limited to this stand's own generated names. A name pattern or the current
// `m.images` map alone never proves anything.
//
// One image may carry SEVERAL generated names: engines that merge identical builds (the
// classic image store on Linux) export `api` and `worker` as one image with two tags, and
// then keep a single `com.docker.compose.service` label, so the service label is not part
// of the proof. Every reference must still be one of this stand's own names.
export function ownedImage(m, image) {
  const tags = image.Config?.Labels ?? {}
  const wrong = Object.entries(labels(m)).filter(([key, value]) => tags[key] !== value)
  const project = tags['com.docker.compose.project']
  if (!fullId.test(image.Id) || wrong.length || (project !== undefined && project !== m.project))
    throw new Error(
      `Unproved image ownership (${[
        ...(fullId.test(image.Id) ? [] : ['id']),
        ...wrong.map(([key]) => key),
        ...(project === undefined || project === m.project ? [] : ['compose project']),
      ].join(', ')})`
    )
  const names = builtServices.map((service) => `${m.project}-${service}`)
  const allowed = new Set(names.map((name) => `${name}:latest`))
  const digest = new RegExp(`^(${names.join('|')})@sha256:[0-9a-f]{64}$`)
  if (
    (image.RepoTags ?? []).some((tag) => !allowed.has(tag)) ||
    (image.RepoDigests ?? []).some((ref) => !digest.test(ref))
  )
    throw new Error('Foreign image reference')
  return image.RepoTags ?? []
}

// Resolve by tag, not response order. Identical images may have multiple names.
export async function builtImageIds(m, execute) {
  const tags = builtServices.map((service) => `${m.project}-${service}:latest`)
  const images = JSON.parse(await execute(['image', 'inspect', ...tags], { capture: true }))
  const ids = new Map()
  if (!Array.isArray(images) || images.length !== tags.length)
    throw Error('Incomplete built image inspection')
  for (const image of images) {
    for (const tag of ownedImage(m, image)) {
      if (ids.has(tag) && ids.get(tag) !== image.Id) throw Error('Conflicting built image IDs')
      ids.set(tag, image.Id)
    }
  }
  if (ids.size !== tags.length) throw Error('Missing built image tag')
  return Object.fromEntries(builtServices.map((s, i) => [s, ids.get(tags[i])]))
}

// Positive label census of everything this stand built, including dangling and
// partial generations that `m.images` (the current runtime generation) cannot know.
export async function imageCensus(m, execute) {
  const listed = await execute(
    ['image', 'ls', '-a', '--no-trunc', '-q', '--filter', `label=${label}=${m.uuid}`],
    { capture: true }
  )
  const ids = [...new Set(lines(listed))]
  if (ids.some((id) => !fullId.test(id))) throw new Error('Incomplete image identity')
  if (!ids.length) return []
  const found = JSON.parse(await execute(['image', 'inspect', ...ids], { capture: true }))
  return orderedInspection('image', ids, found).map((item) => ({
    id: item.Id,
    tags: ownedImage(m, item),
  }))
}

// Fresh physical proof of one candidate by full ID: it must still exist and every
// reference it carries must still be one of this stand's own generated names.
async function proveCandidate(m, execute, id) {
  const [image] = JSON.parse(await execute(['image', 'inspect', id], { capture: true }))
  return ownedImage(m, image)
}

// Removes proved-owned images, never forced and never pruning parents, and succeeds only
// on positively verified absence.
//
// An image may carry several of the stand's own generated names. The engine refuses to
// delete an ID while a SECOND reference remains, and deletes it (together with that one
// reference, whatever it is) when exactly one remains. Protection of a late foreign alias
// therefore DEPENDS ON THE RETAINED ANCHOR: one own name is kept until the final ID
// removal, so an alias that appears at any point either fails the fresh re-proof below or
// makes the engine see two references and refuse the ID removal, and it is never deleted.
// Each own name is untagged only after it is freshly resolved to the candidate's physical
// ID, and the candidate is re-proved before every mutation.
//
// Limit of that protection: a dangling image has NO own name, hence no anchor. A single
// foreign alias added to it after the last proof becomes its only reference, and the final
// ID removal then deletes the image together with that alias. (An image that still has its
// anchor is not affected.)
//
// Boundary: Docker offers no compare-and-delete, so a name rebound, or an alias added,
// between a check and the operation that follows it cannot be excluded; the length of that
// interval is neither bounded nor measured here. A rebound name could then be untagged (or
// deleted, if it was that image's only name). This is the same cooperative boundary as the
// rest of the stand tooling, not a defence against a hostile local actor.
export async function disposeImages(m, execute, save) {
  const owned = await imageCensus(m, execute)
  if (!owned.length) return []
  await assertUnreferenced(
    execute,
    owned.map(({ id }) => id)
  )
  m.imageDisposal = { candidates: owned, startedAt: new Date().toISOString() }
  await save(m)
  const remove = (target) =>
    execute(['image', 'rm', '--no-prune', target], { capture: true }).catch((error) => {
      if (!gone(error)) throw new Error(`Owned image removal refused: ${error.message}`)
    })
  for (const { id } of owned) {
    try {
      const references = await proveCandidate(m, execute, id)
      for (const name of references.slice(0, -1)) {
        await proveCandidate(m, execute, id) // a late alias fails here, before any mutation
        const [target] = JSON.parse(await execute(['image', 'inspect', name], { capture: true }))
        if (target.Id !== id)
          throw new Error('Owned reference no longer resolves to the proved image')
        await remove(name)
      }
      await proveCandidate(m, execute, id) // last proof right before the ID removal
    } catch (error) {
      if (gone(error)) continue
      throw error
    }
    await remove(id)
  }
  if ((await imageCensus(m, execute)).length)
    throw new Error('Owned image removal could not be verified')
  m.imageDisposal.verifiedAt = new Date().toISOString()
  await save(m)
  return owned
}

// Closeout's final inventory: any image labelled for this worktree is unrecorded work.
export async function worktreeImages(worktree, execute) {
  return lines(
    await execute(
      [
        'image',
        'ls',
        '-a',
        '--no-trunc',
        '-q',
        '--filter',
        `label=org.amcore.worktree=${worktree}`,
      ],
      { capture: true }
    )
  )
}
