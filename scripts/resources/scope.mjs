import { randomUUID } from 'node:crypto'
import { basename, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { describeHolders } from './description.mjs'
import { createPressureGate } from './pressure.mjs'
import {
  active,
  connect,
  contextKey,
  directory,
  discard,
  exists,
  remainingGroups,
  markDockerRecovery,
  prune,
  rows,
  settings,
  transaction,
} from './store.mjs'

const supported = ['darwin', 'linux'].includes(process.platform)
const signals = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 }
export const bypass = () =>
  !supported ||
  process.env.GITHUB_ACTIONS === 'true' ||
  process.env.AMCORE_RESOURCE_MODE === 'external'

function project() {
  const root = resolve(import.meta.dirname, '../..')
  return (
    /^- \*\*Product:\*\* (.+)$/m.exec(
      readFileSync(resolve(root, 'PROJECT_CONTEXT.md'), 'utf8')
    )?.[1] ?? basename(root)
  )
}

function admissionState(db, id) {
  prune(db)
  const { enabled, limit, limitSource } = settings()
  const items = rows(db)
  const waiting = items.filter((row) => row.state === 'waiting')
  const index = waiting.findIndex((row) => row.id === id)
  return {
    enabled,
    limit,
    limitSource,
    position: index + 1,
    request: waiting[index],
    occupied: items.length - waiting.length,
    holders: items.filter((row) => row.state !== 'waiting'),
  }
}

function canCheck({ enabled, limit, position, occupied }) {
  return enabled && position === 1 && occupied < limit
}

function tryGrant(db, id, pressure, checkedAt) {
  const state = admissionState(db, id)
  const limit = pressure.reason ? 1 : state.limit
  const expired = performance.now() - checkedAt > 1500
  if (expired || !pressure.ready || !canCheck({ ...state, limit })) return { state, expired }
  db.prepare("UPDATE operations SET state = 'running', decision = NULL WHERE id = ?").run(id)
  return { state, granted: true }
}

async function reportWait(db, tx, label, state, reason, first) {
  const { position, occupied, limit, limitSource, request, warning } = state
  const elapsed = Math.max(0, Math.floor((Date.now() - request.time) / 1000))
  const setup = first
    ? ` Shared limit: ${limit} (${limitSource}). Settings: ${directory}/config.json.`
    : ''
  console.error(
    `${label}: waiting for resources (${position} in line, ${occupied}/${limit} occupied, ${elapsed}s). Project: ${request.project}.${warning} ${reason}. Use pnpm resources.${setup}`
  )
  if (position === 1)
    await tx(() => {
      db.prepare("UPDATE operations SET decision = ? WHERE id = ? AND state = 'waiting'").run(
        JSON.stringify({ reason, time: new Date().toISOString() }),
        request.id
      )
    })
}

async function waitForSlot(db, id, label, signal) {
  const gate = createPressureGate()
  const cancellation = new globalThis.AbortController()
  const abort = signal
    ? globalThis.AbortSignal.any([signal, cancellation.signal])
    : cancellation.signal
  const tx = (update) => transaction(db, update, abort)
  let interrupted,
    lastReason,
    nextNotice = 0
  const stop = (signal) => {
    interrupted = signal
    cancellation.abort()
  }
  for (const signal of Object.keys(signals)) process.on(signal, stop)
  try {
    while (!interrupted) {
      let state = await tx(() => admissionState(db, id))
      if (!state.enabled) return false
      let reason = state.position === 1 ? 'waiting for a slot' : 'queued'
      if (canCheck(state)) {
        const pressure = await gate.check(abort)
        if (interrupted) break
        const checkedAt = performance.now()
        const result = await tx(() => tryGrant(db, id, pressure, checkedAt))
        if (result.granted && performance.now() - checkedAt > 1500) {
          const sql = "UPDATE operations SET state = 'waiting' WHERE id = ?"
          await tx(() => db.prepare(sql).run(id))
          gate.reset()
          continue
        }
        if (interrupted) break
        state = result.state
        if (!state.enabled) return false
        if (result.granted) {
          if (pressure.reason) console.error(`${label}: ${pressure.reason}`)
          return true
        }
        if (result.expired) gate.reset()
        reason = result.expired ? 'load sample expired' : pressure.reason || reason
      } else gate.reset()
      state.warning = describeHolders(state.holders)
      const notice = reason + state.warning
      if (notice !== lastReason || Date.now() >= nextNotice) {
        await reportWait(db, tx, label, state, reason, nextNotice === 0)
        lastReason = notice
        nextNotice = Date.now() + 15000
      }
      await delay(250)
    }
  } catch (cause) {
    if (!interrupted) throw cause
  } finally {
    for (const signal of Object.keys(signals)) process.off(signal, stop)
  }
  const error = new Error(`${label}: resource wait cancelled`)
  error.exitCode = signals[interrupted]
  throw error
}

export async function withResources(label, execute, signal) {
  signal?.throwIfAborted()
  if (bypass()) return execute()
  const inherited = process.env[contextKey]
  if (!inherited && !settings().enabled) return execute()
  const db = await connect()
  try {
    if (inherited) {
      await transaction(db, () => active(db, inherited))
      signal?.throwIfAborted()
      return await execute()
    }
    const id = randomUUID()
    await transaction(db, () => {
      db.prepare(
        `INSERT INTO operations (id,label,project,cwd,pid,time,state)
      VALUES (?,?,?,?,?,?,'waiting')`
      ).run(id, label, project(), process.cwd(), process.pid, Date.now())
    })
    let failed = false
    try {
      // A stand handles interrupts itself, including while its INSERT waits for SQLite.
      signal?.throwIfAborted()
      if (!(await waitForSlot(db, id, label, signal))) {
        await transaction(db, () => discard(db, id))
        signal?.throwIfAborted()
        return await execute()
      }
      process.env[contextKey] = id
      return await execute()
    } catch (error) {
      failed = true
      throw error
    } finally {
      if (process.env[contextKey] === id) delete process.env[contextKey]
      const warning = await transaction(db, () => retireOwner(db, id)).catch((error) => {
        if (!failed) throw error
        return `Queue cleanup failed for ${id}: ${error.message}. Run pnpm resources.`
      })
      if (warning) console.error(warning)
    }
  } finally {
    db.close()
  }
}

function retireOwner(db, id) {
  const row = rows(db).find((item) => item.id === id)
  if (!row) return
  const groups = remainingGroups(JSON.parse(row.groups))
  if (row.docker && !groups.length) {
    markDockerRecovery(db, id)
    return describeHolders([{ ...row, pid: -1, state: 'recovering' }])
  }
  if (groups.length) {
    // Negative one is a sentinel, never used to query a process.
    db.prepare('UPDATE operations SET pid = -1, groups = ? WHERE id = ?').run(
      JSON.stringify(groups),
      id
    )
    return describeHolders([{ ...row, pid: -1 }])
  } else discard(db, id)
}

export async function registerGroup() {
  const id = process.env[contextKey]
  if (!id || bypass()) return
  const db = await connect()
  try {
    await transaction(db, () => {
      const recorded = JSON.parse(active(db, id).groups)
      const groups = recorded.length >= 32 ? remainingGroups(recorded) : recorded
      groups.push(process.pid)
      // A packet cleanup can rebuild the same list. Invalidate recovery previews on every launch.
      db.prepare(
        `UPDATE operations SET groups = ?,
        decision = json_set(COALESCE(decision, '{}'), '$.registration', ?) WHERE id = ?`
      ).run(JSON.stringify(groups), randomUUID(), id)
    })
  } finally {
    db.close()
  }
}

const standStartupLabels = ['local-up', 'stand-up', 'stand-preview']

export async function waitForResourcePhase(phase, signal) {
  const id = process.env[contextKey]
  signal.throwIfAborted()
  if (!id || bypass() || !settings().enabled) return
  const db = await connect()
  try {
    const row = await transaction(db, () => active(db, id), signal)
    if (!standStartupLabels.includes(row.label)) return
    const gate = createPressureGate()
    gate.reset()
    const sql = `UPDATE operations SET decision = NULLIF(json_patch(
        json_remove(COALESCE(decision, '{}'), '$.phase', '$.reason', '$.time'), COALESCE(?, '{}')
      ), '{}') WHERE id = ? AND state = 'running'`
    const update = (decision) => transaction(db, () => db.prepare(sql).run(decision, id), signal)
    let reported = false
    let previous,
      nextNotice = 0
    const clear = async () => {
      if (reported && !signal.aborted) await update(null)
      reported = false
    }
    try {
      while (settings().enabled) {
        signal.throwIfAborted()
        const { ready, reason: checkedReason } = await gate.check(signal)
        const checkedAt = performance.now()
        let reason = checkedReason
        signal.throwIfAborted()
        if (!settings().enabled) return
        if (ready) {
          await clear()
          signal.throwIfAborted()
          if (performance.now() - checkedAt <= 1500) {
            if (reason) console.error(`${row.label}: ${phase}: ${reason}`)
            return
          }
          gate.reset()
          reason = 'load sample expired'
        }
        if (reason !== previous || Date.now() >= nextNotice || !reported) {
          await update(JSON.stringify({ phase, reason, time: new Date().toISOString() }))
          reported = true
          console.error(`${row.label}: waiting before ${phase}. ${reason}. Use pnpm resources.`)
          previous = reason
          nextNotice = Date.now() + 15000
        }
        await delay(250, undefined, { signal })
      }
    } finally {
      await clear()
    }
  } finally {
    db.close()
  }
}

async function acknowledgeDocker(db, id, update) {
  try {
    await transaction(db, update)
  } catch (cause) {
    throw new Error(
      `SQLite could not record the Docker result for ${id}. Do not repeat the operation. Run pnpm resources. ${cause.message}`,
      { cause }
    )
  }
}

export async function withDockerAttempt(execute, signal) {
  signal?.throwIfAborted()
  const id = process.env[contextKey]
  if (!id || bypass()) return execute()
  const db = await connect()
  try {
    await transaction(
      db,
      () => {
        signal?.throwIfAborted()
        active(db, id)
        db.prepare('UPDATE operations SET docker = docker + 1 WHERE id = ?').run(id)
      },
      signal
    )
    let value
    try {
      value = await execute()
    } catch (error) {
      console.error(
        `Docker operation ${id} failed. Check the original builder and run pnpm resources.`
      )
      throw error
    }
    await acknowledgeDocker(db, id, () =>
      db.prepare('UPDATE operations SET docker = docker - 1 WHERE id = ?').run(id)
    )
    return value
  } finally {
    db.close()
  }
}

export const standBuildOperation = () => (bypass() ? undefined : process.env[contextKey])

export async function updateStandBuild(id, identity, register = false) {
  if (!id || bypass()) return
  const db = await connect()
  try {
    if (!register)
      return await acknowledgeDocker(db, id, () =>
        db
          .prepare(
            `UPDATE operations SET docker = docker - 1,
          decision = json_remove(decision, '$.standBuild')
          WHERE id = ? AND state IN ('running', 'recovering') AND docker > 0
          AND json_extract(decision, '$.standBuild') = ?`
          )
          .run(id, identity)
      )
    await transaction(db, () => {
      const row = active(db, id)
      if (row.pid <= 0 || !exists(row.pid))
        throw new Error('Queue owner exited before image publication')
      if (JSON.parse(row.decision ?? '{}').standBuild)
        throw new Error('Resource operation already has an open stand build')
      db.prepare(
        `UPDATE operations SET docker = docker + 1,
        decision = json_set(COALESCE(decision, '{}'), '$.standBuild', ?) WHERE id = ?`
      ).run(identity, id)
    })
  } finally {
    db.close()
  }
}

export async function releaseStandStartup() {
  const id = process.env[contextKey]
  if (!id || bypass()) return
  const db = await connect()
  try {
    await transaction(db, () => {
      const row = active(db, id)
      if (!standStartupLabels.includes(row.label)) return
      if (row.docker) throw new Error('Stand Docker work is still unconfirmed')
      discard(db, id)
    })
    delete process.env[contextKey]
  } finally {
    db.close()
  }
}
