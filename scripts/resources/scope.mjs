import { randomUUID } from 'node:crypto'
import { basename, resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import {
  active,
  connect,
  contextKey,
  directory,
  discard,
  exists,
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

async function waitForSlot(db, id, label) {
  let interrupted = false
  let nextNotice = 0
  const stop = (signal) => {
    interrupted = signal
  }
  for (const signal of Object.keys(signals)) process.on(signal, stop)
  try {
    while (!interrupted) {
      const { enabled, limit, limitSource } = settings()
      const admission = transaction(db, () => {
        prune(db)
        if (!enabled) return { disabled: true }
        const items = rows(db)
        const waiting = items.filter((row) => row.state === 'waiting')
        const position = waiting.findIndex((row) => row.id === id) + 1
        const occupied = items.length - waiting.length
        if (position === 1 && occupied < limit) {
          db.prepare("UPDATE operations SET state = 'running' WHERE id = ?").run(id)
          return { granted: true }
        }
        return { position, occupied, recovering: items.some((row) => row.state === 'recovering') }
      })
      if (admission.granted) return true
      if (admission.disabled) return false
      if (Date.now() >= nextNotice) {
        const warning = admission.recovering ? ' Docker recovery pending.' : ''
        const setup =
          nextNotice === 0
            ? ` Shared limit: ${limit} (${limitSource}). Settings: ${directory}/config.json.`
            : ''
        console.error(
          `${label}: waiting for resources (${admission.position} in line, ${admission.occupied}/${limit} occupied).${warning} Use pnpm resources.${setup}`
        )
        nextNotice = Date.now() + 15000
      }
      await delay(250)
    }
    const error = new Error(`${label}: resource wait cancelled`)
    error.exitCode = signals[interrupted]
    throw error
  } finally {
    for (const signal of Object.keys(signals)) process.off(signal, stop)
  }
}

export async function withResources(label, execute) {
  if (bypass()) return execute()
  const inherited = process.env[contextKey]
  if (!inherited && !settings().enabled) return execute()
  const db = await connect()
  try {
    if (inherited) {
      transaction(db, () => active(db, inherited))
      return await execute()
    }
    const id = randomUUID()
    db.prepare(
      `INSERT INTO operations (id,label,project,cwd,pid,time,state)
      VALUES (?,?,?,?,?,?,'waiting')`
    ).run(id, label, project(), process.cwd(), process.pid, Date.now())
    try {
      if (!(await waitForSlot(db, id, label))) {
        discard(db, id)
        return await execute()
      }
      process.env[contextKey] = id
      return await execute()
    } finally {
      if (process.env[contextKey] === id) delete process.env[contextKey]
      transaction(db, () => retireOwner(db, id))
    }
  } finally {
    db.close()
  }
}

function retireOwner(db, id) {
  const row = rows(db).find((item) => item.id === id)
  if (!row) return
  if (row.docker || JSON.parse(row.groups).some((pid) => exists(-pid))) {
    // Negative one is a sentinel, never used to query a process.
    db.prepare('UPDATE operations SET pid = -1 WHERE id = ?').run(id)
  } else discard(db, id)
}

export async function registerGroup() {
  const id = process.env[contextKey]
  if (!id || bypass()) return
  const db = await connect()
  try {
    transaction(db, () => {
      const groups = JSON.parse(active(db, id).groups)
      groups.push(process.pid)
      db.prepare('UPDATE operations SET groups = ? WHERE id = ?').run(JSON.stringify(groups), id)
    })
  } finally {
    db.close()
  }
}

export async function withDockerAttempt(execute) {
  const id = process.env[contextKey]
  if (!id || bypass()) return execute()
  const db = await connect()
  try {
    transaction(db, () => {
      active(db, id)
      db.prepare('UPDATE operations SET docker = docker + 1 WHERE id = ?').run(id)
    })
    const value = await execute()
    db.prepare('UPDATE operations SET docker = docker - 1 WHERE id = ?').run(id)
    return value
  } finally {
    db.close()
  }
}

export async function releaseStandStartup() {
  const id = process.env[contextKey]
  if (!id || bypass()) return
  const db = await connect()
  try {
    transaction(db, () => {
      const row = active(db, id)
      if (!['local-up', 'stand-up', 'stand-preview'].includes(row.label)) return
      if (row.docker) throw new Error('Stand Docker work is still unconfirmed')
      discard(db, id)
    })
    delete process.env[contextKey]
  } finally {
    db.close()
  }
}
