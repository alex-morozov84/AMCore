import { createHash } from 'node:crypto'
import { describeInspection } from './description.mjs'
import { discard, markDockerRecovery, processPresence, transaction } from './store.mjs'

const usage =
  'Use pnpm resources inspect ID [PGID...] then pnpm resources recover ID SNAPSHOT --confirm-inactive REASON PGID [PGID...]'

function inspect(db, id, args) {
  if (!id || args.some((arg) => !/^[1-9]\d*$/.test(arg))) throw new Error(usage)
  const selected = [...new Set(args.map(Number))].sort((a, b) => a - b)
  const row = db.prepare("SELECT * FROM operations WHERE id = ? AND state != 'resolved'").get(id)
  if (!row) throw new Error('Resource operation no longer exists')
  const groups = [...new Set(JSON.parse(row.groups))]
  if (selected.some((pid) => !Number.isSafeInteger(pid) || pid <= 1 || !groups.includes(pid)))
    throw new Error('Select only process groups recorded for this operation')
  const owner = row.pid > 0 ? processPresence(row.pid) : 'retired'
  const observed = groups.map((pid) => ({ pid, presence: processPresence(-pid) }))
  const snapshot = createHash('sha256')
    .update(JSON.stringify([row, selected, owner, observed]))
    .digest('hex')
  return { row, owner, observed, selected, snapshot }
}

function apply(db, id, snapshot, confirmation, reason, groups) {
  if (
    !groups.length ||
    confirmation !== '--confirm-inactive' ||
    !reason ||
    reason.trim().length < 10
  )
    throw new Error(usage)
  return transaction(db, () => {
    const current = inspect(db, id, groups)
    if (current.snapshot !== snapshot)
      throw new Error('Operation or process observations changed. Inspect again before confirming.')
    if (!['absent', 'retired'].includes(current.owner))
      throw new Error('Owner absence is unconfirmed. Keep the operation in the queue.')
    if (
      current.observed.some(
        ({ pid, presence }) => current.selected.includes(pid) && presence === 'access denied'
      )
    )
      throw new Error('Access denied for a selected group. Keep its recorded number.')
    const remaining = current.observed
      .filter(({ pid, presence }) => !current.selected.includes(pid) && presence !== 'absent')
      .map(({ pid }) => pid)
    if (remaining.length) {
      db.prepare('UPDATE operations SET pid = -1, groups = ? WHERE id = ?').run(
        JSON.stringify(remaining),
        id
      )
      return 'Other recorded groups still hold the slot.'
    }
    if (current.row.docker) {
      markDockerRecovery(db, id)
      return 'Docker outcome unconfirmed. Check the build before using pnpm resources resolve.'
    }
    discard(db, id)
    return 'Released the resource operation.'
  })
}

export async function recoverOperation(db, action, [id, ...args]) {
  if (action === 'recover') {
    const [snapshot, confirmation, reason, ...groups] = args
    const result = await apply(db, id, snapshot, confirmation, reason, groups)
    console.log(`${id}: ${result} Reason: ${reason.trim()}`)
    return
  }
  const { row, owner, observed, selected, snapshot } = await transaction(db, () =>
    inspect(db, id, args)
  )
  console.log(describeInspection(row))
  console.log(`Owner ${row.pid}: ${owner} | Pending Docker attempts: ${row.docker}`)
  for (const { pid, presence } of observed)
    console.log(`Group ${pid}: ${presence}${selected.includes(pid) ? ' (selected)' : ''}`)
  console.log(
    'A present group number can belong to a different process. Verify each selected group independently.'
  )
  if (selected.length) console.log(`Snapshot: ${snapshot}`)
}
