import {
  connect,
  directory,
  exists,
  prune,
  resolveDocker,
  rows,
  settings,
  transaction,
} from './resources/store.mjs'
import { bypass, withDockerAttempt, withResources } from './resources/scope.mjs'
import { runCommand } from './resources/command.mjs'
import { recoverOperation } from './resources/recovery.mjs'

function checkExit(code) {
  if (code !== 0) throw Object.assign(new Error('Resource command failed'), { exitCode: code })
  return code
}

async function main() {
  const [action, ...args] = process.argv.slice(2)
  if (action === 'run' || action === 'task' || action === 'nested') {
    const docker = args[0] === '--docker'
    if (docker) args.shift()
    const label = action === 'run' ? (docker ? 'Docker' : 'custom') : args.shift()
    if (args.shift() !== '--' || !args.length || !/^[\w-]{1,60}$/.test(label))
      throw new Error('Use pnpm resources run [--docker] -- COMMAND [ARG...]')
    const [command, ...argv] = args
    const run = () => runCommand(command, argv)
    if (action === 'nested') return run()
    return withResources(
      label,
      docker ? () => withDockerAttempt(async () => checkExit(await run())) : run
    )
  }
  if (bypass()) {
    console.log('Local resource queue is unavailable in this execution environment')
    return 0
  }
  const db = await connect()
  try {
    if (action === 'inspect' || action === 'recover') {
      recoverOperation(db, action, args)
      return 0
    }
    transaction(db, () => prune(db))
    if (action === 'resolve' && args.length === 3 && args[1] === '--accept-uncertain-docker') {
      resolveDocker(db, args[0], args[2])
      console.log(
        `Released resource operation ${args[0]} after accepting its uncertain Docker outcome`
      )
    } else if (action === undefined) {
      const { enabled, limit, limitSource } = settings()
      console.log(
        enabled
          ? `Shared resource limit: ${limit} (${limitSource})`
          : 'Local resource queue disabled'
      )
      console.log(`Settings: ${directory}/config.json`)
      let position = 0
      for (const row of rows(db)) {
        const state = row.state === 'waiting' ? `waiting #${++position}` : row.state
        const elapsed = Math.floor((Date.now() - row.time) / 1000)
        const docker = row.docker ? ' | Docker outcome unconfirmed' : ''
        const decision =
          ['waiting', 'running'].includes(row.state) && row.decision
            ? JSON.parse(row.decision)
            : null
        const phase = decision?.phase ? `waiting before ${decision.phase}: ` : ''
        const lastCheck = decision?.reason
          ? ` | ${phase}${decision.reason} (last check ${decision.time})`
          : ''
        const groups = JSON.parse(row.groups).filter((pid) => exists(-pid)).length
        console.log(
          `${state} | ${row.id} | ${row.project} | ${row.cwd} | ${row.label} | ${elapsed}s | ${groups} group numbers present${docker}${lastCheck}`
        )
      }
    } else
      throw new Error(
        'Use pnpm resources, resources run, resources inspect, resources recover, or resources resolve'
      )
    return 0
  } finally {
    db.close()
  }
}

try {
  process.exitCode = await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = error.exitCode ?? 1
}
