import { mkdirSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const directory = join(homedir(), '.amcore', 'resources')
export const contextKey = 'AMCORE_RESOURCE_OPERATION'

export function settings() {
  let config
  try {
    config = JSON.parse(readFileSync(join(directory, 'config.json'), 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT')
      throw new Error(`Cannot read resource queue settings in ${directory}: ${error.message}`)
    config = {}
  }
  if (!config || Array.isArray(config) || typeof config !== 'object')
    throw new Error('Resource queue settings must be an object')
  const { enabled = true, limit = 1 } = config
  if (typeof enabled !== 'boolean' || !Number.isSafeInteger(limit) || limit < 1)
    throw new Error(
      'Resource queue settings require a boolean enabled and a positive integer limit'
    )
  return { enabled, limit, limitSource: Object.hasOwn(config, 'limit') ? 'configured' : 'default' }
}

export function processPresence(pid) {
  try {
    process.kill(pid, 0)
    return 'present'
  } catch (error) {
    if (error.code === 'ESRCH') return 'absent'
    if (error.code === 'EPERM') return 'access denied'
    throw error
  }
}

export function exists(pid) {
  return processPresence(pid) !== 'absent'
}

export function remainingGroups(groups) {
  return [...new Set(groups)].filter((pid) => exists(-pid))
}

export function markDockerRecovery(db, id) {
  db.prepare(
    "UPDATE operations SET state = 'recovering', pid = -1, groups = '[]' WHERE id = ?"
  ).run(id)
}

export function busy(row) {
  return (row.pid > 0 && exists(row.pid)) || JSON.parse(row.groups).some((pid) => exists(-pid))
}

function initialize(db) {
  const { user_version: version } = db.prepare('PRAGMA user_version').get()
  if (version === 1) return
  if (version !== 0) throw new Error(`Resource queue protocol ${version} is unsupported`)
  db.exec(`
    CREATE TABLE operations (
      id TEXT PRIMARY KEY, label TEXT NOT NULL, project TEXT NOT NULL, cwd TEXT NOT NULL,
      pid INTEGER NOT NULL, time INTEGER NOT NULL, state TEXT NOT NULL,
      groups TEXT NOT NULL DEFAULT '[]', docker INTEGER NOT NULL DEFAULT 0,
      decision TEXT
    ) STRICT;
    PRAGMA user_version = 1;
  `)
}

// An empty IMMEDIATE transaction can still hit BUSY at COMMIT under a reader.
// Existing queues need only a version check. Recheck under the writer lock on setup.
function initialized(db) {
  try {
    return db.prepare('PRAGMA user_version').get().user_version === 1
  } catch (error) {
    if (error.errcode !== 5) throw error
    return false
  }
}

export async function connect() {
  const { DatabaseSync } = await import('node:sqlite')
  let db
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    db = new DatabaseSync(join(directory, 'queue.sqlite'), { timeout: 100 })
    if (!initialized(db)) await transaction(db, () => initialize(db))
    return db
  } catch (error) {
    db?.close()
    throw new Error(`Cannot open resource queue in ${directory}: ${error.message}`, {
      cause: error,
    })
  }
}

// SQLite leaves a BUSY COMMIT open. Retry that boundary, never the action.
async function boundary(db, committing, signal, budget) {
  const sql = committing ? 'COMMIT' : 'BEGIN IMMEDIATE'
  const start = performance.now()
  let attempts = 0
  for (;;) {
    signal?.throwIfAborted()
    try {
      return db.exec(sql)
    } catch (error) {
      if (error.errcode !== 5 || db.isTransaction !== committing) throw error
      if (!attempts++)
        console.error(
          `Queue database busy during ${sql}. Waiting for the writer or reader. No command retry.`
        )
      if (performance.now() - start > budget)
        throw new Error(
          `Queue database still busy during ${sql}. Check the local SQLite users of ${directory}/queue.sqlite and run pnpm resources before retrying.`,
          { cause: error }
        )
      await delay(Math.min(100, attempts * 15), undefined, { signal })
    }
  }
}

export async function transaction(db, update, signal) {
  await boundary(db, false, signal, signal ? Infinity : 12000)
  try {
    signal?.throwIfAborted()
    const result = update()
    // A reader can block the waiting client just as easily as the result writer.
    await boundary(db, true, signal, 8000)
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

export function rows(db) {
  return db.prepare("SELECT * FROM operations WHERE state != 'resolved' ORDER BY rowid").all()
}

export function discard(db, id) {
  db.prepare('DELETE FROM operations WHERE id = ?').run(id)
}

export function prune(db) {
  for (const row of rows(db)) {
    if (busy(row)) continue
    if (row.docker === 0) discard(db, row.id)
    else if (row.state !== 'recovering') markDockerRecovery(db, row.id)
  }
}

export function active(db, id) {
  const row = db.prepare("SELECT * FROM operations WHERE id = ? AND state = 'running'").get(id)
  if (!row || !busy(row)) throw new Error('Resource operation has already ended')
  return row
}

export function resolveDocker(db, id, reason) {
  if (typeof id !== 'string' || typeof reason !== 'string' || reason.trim().length < 10)
    throw new Error('Provide an operation ID and a written reason of at least 10 characters')
  return transaction(db, () => {
    const row = db.prepare("SELECT * FROM operations WHERE id = ? AND state = 'recovering'").get(id)
    if (!row || row.docker < 1 || busy(row))
      throw new Error('Resource operation is not eligible for Docker recovery')
    db.prepare("UPDATE operations SET state = 'resolved', decision = ? WHERE id = ?").run(
      JSON.stringify({ reason: reason.trim(), time: new Date().toISOString() }),
      id
    )
    db.exec(`DELETE FROM operations WHERE state = 'resolved' AND rowid NOT IN
      (SELECT rowid FROM operations WHERE state = 'resolved' ORDER BY rowid DESC LIMIT 20)`)
  })
}
