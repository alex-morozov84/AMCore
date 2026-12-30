function parseDecision(value) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function describeStandBuild(decision, cwd, inspect) {
  const identity = typeof decision?.standBuild === 'string' && parseDecision(decision.standBuild)
  if (!Array.isArray(identity) || identity.length !== 5) return ''
  const [worktree, stand, allocation, generation, invocation] = identity
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
  if (
    typeof worktree !== 'string' ||
    !worktree.startsWith('/') ||
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(worktree) ||
    typeof stand !== 'string' ||
    !/^[a-z0-9-]{1,80}$/.test(stand) ||
    ![allocation, generation, invocation].every((id) => typeof id === 'string' && uuid.test(id))
  )
    return ''
  if (inspect)
    return ` | Stand: ${stand} | Stand checkout: ${JSON.stringify(worktree)} | Stand UUID: ${allocation} | Stand attempt: ${generation} | Build attempt: ${invocation}`
  const location = worktree === cwd ? '' : ` | Stand checkout: ${JSON.stringify(worktree)}`
  return ` | In the stand checkout use pnpm stand status --id ${stand} --diagnostics | Stand: ${stand}${location} | Build attempt: ${invocation}`
}

const safe = (value) => String(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '?')

export function describeInspection(row) {
  const link = row.docker ? describeStandBuild(parseDecision(row.decision), row.cwd, true) : ''
  return safe(`${row.id} | ${row.project} | ${row.cwd} | ${row.label} | ${row.state}${link}`)
}

export function describe(row, state = row.state, counts = '') {
  const details = parseDecision(row.decision)
  const stand = row.docker ? describeStandBuild(details, row.cwd) : ''
  const phase = details?.phase ? `waiting before ${details.phase}: ` : ''
  const last =
    details?.reason && state !== 'recovering'
      ? ` | ${phase}${details.reason} (last check ${details.time})`
      : ''
  let action =
    row.pid === -1
      ? `Inspect remaining groups with pnpm resources inspect ${row.id}`
      : stand
        ? 'Docker build in progress. Wait for the result'
        : 'Operation in progress. Wait'
  if (state === 'recovering') {
    const next = stand
      ? 'The build operator must check the saved result and any standing owner approval for this checkout.'
      : 'Check the original Docker work.'
    const resolve = /^[\w-]+$/.test(row.id)
      ? `pnpm resources resolve ${row.id} --accept-uncertain-docker "<reason>"`
      : 'verify operation ID'
    const authority =
      row.docker === 1 && stand
        ? 'With verified approval for this build'
        : 'Only with explicit owner approval for the entire operation'
    action = `${next} Inspect with pnpm resources inspect ${row.id} (${row.docker} pending). ${authority}: ${resolve}. Cleanup is separate.`
  }
  const docker = row.docker ? ' | Docker outcome unconfirmed' : ''
  const detail =
    state === 'recovering'
      ? stand
        ? 'Build result missing after possible image publication'
        : 'No verified Docker result'
      : ''
  const hint = row.state === 'waiting' ? '' : ` | ${detail ? detail + '. ' : ''}${action}`
  return safe(
    `${state} | ${row.id} | ${row.project} | ${row.cwd} | ${row.label}${counts}${hint}${last}${docker}${stand}`
  )
}

export const describeHolders = (rows) =>
  rows.map((row) => ` Holding slot: ${describe(row)}.`).join('')
