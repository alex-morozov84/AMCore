import { withResources } from './resources/scope.mjs'
import { isDeepStrictEqual } from 'node:util'
import { assertNoPendingBuild } from './stand/build-intent.mjs'
import { selection, confirmSelection } from './stand/preview-access.mjs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { lease, load, root, stateRoot } from './stand/state.mjs'
import { children, run as runProcess, setJournal, signalLeader } from './stand/process.mjs'
import { docker, engine } from './stand/docker.mjs'
import { labels } from './stand/config.mjs'
import * as dispatch from './stand/local-dispatch.mjs'
import { localWatchStatus } from './stand/local-watch-status.mjs'
import { consoleEdgeFiles } from './lib/console-edge.mjs'
import { productAdminEdgeFiles } from './lib/product-admin-edge.mjs'

const cancellation = new globalThis.AbortController()

function run(action, id, token, options = []) {
  return runProcess(
    process.execPath,
    [
      join(root, 'scripts/stand.mjs'),
      action,
      '--id',
      id,
      '--local-dispatch-token',
      token,
      ...options,
    ],
    { cwd: root, env: process.env, signal: cancellation.signal, graceful: true }
  )
}

async function reportStatus(stands, selected) {
  console.log(`Selected configuration: ${selected ?? 'unavailable'}`)
  for (const stand of stands) {
    if (stand.state === 'purged') continue
    if (stand.state === 'unallocated') {
      console.log(`${stand.id}: no stand manifest; inspect interruption with pnpm local recover`)
      continue
    }
    const filters = Object.entries(labels(stand)).flatMap(([key, value]) => [
      '--filter',
      `label=${key}=${value}`,
    ])
    try {
      const running = (
        await docker(stand, ['ps', ...filters, '--format', '{{.Names}}'], { capture: true })
      ).trim()
      console.log(
        `${stand.id}: ${running ? `running containers · ${stand.origins.product}` : 'no running containers'}`
      )
      const watch = localWatchStatus(stand)
      if (watch) console.log(`  Compose Watch: ${watch}`)
    } catch (error) {
      console.log(`${stand.id}: actual state unknown (${error.message})`)
    }
  }
  if (!stands.some((stand) => stand.id === selected))
    console.log('No dataset for the selected configuration.')
}

async function productStands() {
  const entries = await readdir(stateRoot).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const manifests = await Promise.all(
    entries.filter(dispatch.isProductStandId).map((id) =>
      load(id).catch((error) => {
        if (error.code !== 'ENOENT') throw error
        return { id, state: 'unallocated' }
      })
    )
  )
  return manifests
}

const request = { use: 'local' }
async function main(selected, expected) {
  if (action === 'recover') return dispatch.recoverLocalDispatch()
  if (action === 'status') {
    const stands = await productStands()
    const current = await selection(request)
      .then(dispatch.configuredTarget)
      .catch(() => undefined)
    return reportStatus(stands, current?.id)
  }
  if (action === 'up') {
    await confirmSelection(request, selected)
    await engine({ watch: true })
  }
  const { release, token } = await lease(dispatch.localDispatchId, action).catch((error) => {
    throw new Error(
      `${error.message}. If Watch is running, stop it in its terminal. If interrupted, use pnpm local recover.`,
      { cause: error }
    )
  })
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
    process.on(signal, () => {
      if (!cancellation.signal.aborted) cancellation.abort(signal)
      else {
        try {
          for (const child of children) signalLeader(child, signal)
        } catch (error) {
          console.error(error.message)
        }
      }
    })
  setJournal(join(stateRoot, dispatch.localDispatchId, 'lease', 'children.json'))
  let id
  try {
    const stands = await productStands()
    if (action === 'up') {
      consoleEdgeFiles(root)
      productAdminEdgeFiles(root)
      const target = await dispatch.configuredTarget(selected)
      if (!isDeepStrictEqual(expected, target))
        throw new Error('Local dataset changed while waiting')
      id = target.id
      const current = stands.find((m) => m.id === id)
      assertNoPendingBuild(current)
      await confirmSelection(request, selected, current)
    }
    if (
      id &&
      stands.some((stand) => stand.id !== id && stand.state !== 'purged') &&
      !stands.some((stand) => stand.id === id && stand.state === 'app-ready')
    )
      console.log(
        'Using the dataset for the current product settings. Other local datasets are retained.'
      )
    for (const stand of stands) {
      if (['stopped', 'purged', 'unallocated'].includes(stand.state) || stand.id === id) continue
      await run('down', stand.id, token)
    }
    if (id) {
      await run('up', id, token, ['--settings-policy', 'preserve'])
    }
  } catch (error) {
    if (cancellation.signal.aborted) {
      process.exitCode = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 }[cancellation.signal.reason]
      return
    }
    await productStands()
      .then((stands) => reportStatus(stands, id))
      .catch(() => console.log('Actual stand state unavailable. Run pnpm local status.'))
    throw error
  } finally {
    setJournal(undefined)
    if (children.size === 0) await release()
    else console.error('Process ownership is still active. Use pnpm local recover after it exits.')
  }
}

const [action = 'up', ...extra] = process.argv.slice(2)
async function launch() {
  if (extra.length || !['up', 'down', 'status', 'recover'].includes(action))
    throw new Error('Usage: pnpm local [up|down|status|recover]')
  if (action !== 'up') return main()
  const selected = await selection(request)
  const target = await dispatch.configuredTarget(selected)
  if (target.uuid) {
    const current = await load(target.id)
    assertNoPendingBuild(current)
    await confirmSelection(request, selected, current)
  }
  return withResources('local-up', () => main(selected, target))
}
launch().catch((error) => {
  console.error(error.message)
  process.exitCode = error.exitCode ?? 1
})
