import { randomUUID } from 'node:crypto'
import { builtServices } from './config.mjs'
import { standBuildOperation, updateStandBuild } from '../resources/scope.mjs'
import { signalsSent, standCancellationSignal } from './process.mjs'
import { save } from './state.mjs'

// A prepared attempt has not been dispatched. A pending attempt may be writing
// images even after the host-side command exits. Only an unsignalled success
// or a proved pre-dispatch refusal settles it. Risk acceptance stays separate.
export const unresolvedBuilds = (m) =>
  (m.builds ?? []).filter((b) => b.state === 'pending' || b.state === 'prepared')

function unresolved(m, entries) {
  const error = new Error(
    `Build attempt ${entries.map((b) => (b.operation ? `${b.invocation} (queue ${b.operation})` : b.invocation)).join(', ')} has no verified Docker result. ` +
      `Check pnpm resources and pnpm stand status --id ${m.id} --diagnostics. Keep the stand record and source. ` +
      `Only the owner may separately authorize deleting stand data and accepting a possible late export with ` +
      `pnpm stand down --id ${m.id} --purge --accept-unresolved-build "<reason>" ` +
      `(use recover instead of down for a retained lease). This does not release the queue.`
  )
  error.code = 'BUILD_UNRESOLVED'
  return error
}

// `persist` is the manifest writer; tests inject a recorder.
export async function beginBuild(m, persist = save) {
  const entry = {
    invocation: randomUUID(),
    state: 'prepared',
    operation: standBuildOperation(),
    services: [...builtServices],
    startedAt: new Date().toISOString(),
    sourceHash: m.sourceHash,
    engine: m.engine,
  }
  const builds = [...(m.builds ?? []), entry]
  await persist({ ...m, builds })
  m.builds = builds
  return entry
}

export async function settleBuild(m, entry, persist = save) {
  await recordBuild(
    m,
    entry,
    {
      state: 'settled',
      outcome: 'succeeded',
      evidence: 'compose-build-exit-0',
      settledAt: new Date().toISOString(),
    },
    persist
  )
}

function buildIdentity(m, entry) {
  return JSON.stringify([m.worktree, m.id, m.uuid, m.attempt, entry.invocation])
}

async function recordBuild(m, entry, fields, persist) {
  const builds = m.builds.map((build) => (build === entry ? { ...build, ...fields } : build))
  await persist({ ...m, builds })
  Object.assign(entry, fields)
}

export async function reconcileBuilds(m, persist = save) {
  for (const entry of m.builds ?? []) {
    if (entry.state === 'prepared')
      await recordBuild(m, entry, { state: 'settled', evidence: 'not-dispatched' }, persist)
    if (entry.state === 'settled') await updateStandBuild(entry.operation, buildIdentity(m, entry))
  }
}

// A sent build settles only after an unsignalled return. A known pre-spawn
// rejection is the only failure that can settle without a Docker response.
export async function runBuild(m, build, persist = save, signals = signalsSent) {
  assertBuildsResolved(m)
  const entry = await beginBuild(m, persist)
  const identity = buildIdentity(m, entry)
  await updateStandBuild(entry.operation, identity, true)
  try {
    await dispatchBuild(m, entry, build, persist, signals)
  } catch (error) {
    if (!error.beforeBuildSpawn) {
      // A refused pending write (including a lost lease after registration)
      // cannot have launched Docker. Do not write to the stand through a lost lease.
      if (entry.state === 'prepared') await updateStandBuild(entry.operation, identity)
      else
        console.error(
          `Stand ${m.id}: Docker outcome unconfirmed for build ${entry.invocation}${entry.operation ? ` (queue ${entry.operation})` : ''}. Check stand and queue recovery separately.`
        )
      throw error
    }
    await recordBuild(m, entry, { state: 'settled', evidence: 'not-dispatched' }, persist)
    await updateStandBuild(entry.operation, identity)
    throw error
  }
  await settleBuild(m, entry, persist)
  await updateStandBuild(entry.operation, identity)
}

async function dispatchBuild(m, entry, build, persist, signals) {
  const signal = standCancellationSignal()
  if (!signal.aborted) await recordBuild(m, entry, { state: 'pending' }, persist)
  if (signal.aborted)
    throw Object.assign(new Error('Stand interrupted'), { beforeBuildSpawn: true })
  const before = signals()
  await build()
  if (signals() !== before)
    throw Object.assign(
      new Error(`Build attempt ${entry.invocation} was signalled; export unconfirmed`),
      {
        code: 'BUILD_SIGNALLED',
      }
    )
}

export async function acceptBuildRisk(m, reason, persist = save) {
  const pending = unresolvedBuilds(m)
  if (!pending.length) return
  if (typeof reason !== 'string' || reason.trim().length < 10) {
    const error = new Error(
      'Accepting an unresolved build requires a written reason (10+ characters)'
    )
    error.code = 'BUILD_REASON_REQUIRED'
    throw error
  }
  const acceptance = { reason: reason.trim(), at: new Date().toISOString() }
  const builds = m.builds.map((entry) =>
    pending.includes(entry) ? { ...entry, state: 'accepted-risk', acceptance } : entry
  )
  await persist({ ...m, builds })
  m.builds = builds
}

// A prepared attempt can still be reconciled under the stand lease.
export function assertNoPendingBuild(m) {
  const pending = m?.builds?.filter((entry) => entry.state === 'pending')
  if (pending?.length) throw unresolved(m, pending)
}

// Used both before starting another build (never overwrite an unresolved attempt) and
// before declaring a purge or closeout complete.
export function assertBuildsResolved(m) {
  const pending = unresolvedBuilds(m)
  if (pending.length) throw unresolved(m, pending)
}
