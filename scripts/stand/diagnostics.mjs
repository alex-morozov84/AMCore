import { isDeepStrictEqual } from 'node:util'
import { readdir } from 'node:fs/promises'
import { engine } from './docker.mjs'
import { run } from './process.mjs'
import { owned } from './ownership.mjs'
import { load, stateRoot } from './state.mjs'
import { localDispatchId } from './local-dispatch.mjs'
import { localWatchStatus } from './local-watch-status.mjs'
import { portalProbe } from './mobile-health.mjs'

const inspect =
  '{"Id":{{json .Id}},"Labels":{{json .Config.Labels}},"Mounts":{{json .Mounts}},' +
  '"HostConfig":{"NetworkMode":{{json .HostConfig.NetworkMode}}},"RestartCount":{{.RestartCount}},' +
  '"State":{"Status":{{json .State.Status}},"ExitCode":{{.State.ExitCode}},' +
  '"OOMKilled":{{.State.OOMKilled}}{{if index .State "Health"}},"Health":{"Status":{{json .State.Health.Status}}}{{end}}}}'

export function observation(c, records, current) {
  const { Id, Labels, State, RestartCount } = c
  const uuid = Labels['org.amcore.stand']
  const attempt = Labels['org.amcore.attempt']
  const service = Labels['com.docker.compose.service']
  const m = records.find(
    (r) => r.uuid === uuid && r.attempt === attempt && r.worktree === Labels['org.amcore.worktree']
  )
  let verified = false
  if (m && isDeepStrictEqual(m.engine, current)) {
    try {
      owned(m, c, 'container')
      verified = true
    } catch {
      /* Labels alone do not prove this allocation. */
    }
  }
  const stopped = ['dead', 'exited'].includes(State.Status)
  return {
    uuid,
    attempt,
    service,
    container: Id,
    verified,
    id: verified ? m.id : undefined,
    state: State.Status,
    health: State.Health?.Status ?? null,
    restarts: RestartCount ?? null,
    exitCode: stopped ? State.ExitCode : null,
    oomKilled: State.OOMKilled ?? null,
    confirmedOomExit: stopped && State.OOMKilled === true,
    memory: null,
  }
}

async function containers(records, report, signal, execute, current) {
  const selected = records.find((r) => r.id === report.id)
  if (selected?.engine && !isDeepStrictEqual(selected.engine, current))
    report.errors.push('Selected stand uses a different Docker engine')
  const docker = (args, onOutput) => {
    signal.throwIfAborted()
    return execute('docker', ['--host', current.endpoint, ...args], {
      capture: true,
      signal,
      onOutput,
    })
  }
  const ids = (await docker(['ps', '-aq', '--no-trunc', '--filter', 'label=org.amcore.stand']))
    .trim()
    .split('\n')
    .filter(Boolean)
  if (ids.some((id) => !/^[0-9a-f]{64}$/.test(id))) throw new Error('Invalid container ID')
  if (!ids.length) return
  // The runner rejects on a partial inspect. Retain the successful rows.
  let output = ''
  await docker(['container', 'inspect', '--format', inspect, ...ids], (chunk, stream) => {
    if (stream === 'stdout') output += chunk
  }).catch(() =>
    report.errors.push(signal.aborted ? 'Docker timed out' : 'Incomplete container inspection')
  )
  for (const line of output.trim().split('\n').filter(Boolean)) {
    const c = JSON.parse(line)
    if (ids.includes(c.Id)) report.containers.push(observation(c, records, current))
  }
  if (report.containers.length !== ids.length && !report.errors.length)
    report.errors.push('Incomplete container inspection')
  const running = report.containers.filter((c) => c.state === 'running')
  if (!running.length) return
  const stats = await docker([
    'stats',
    '--no-stream',
    '--no-trunc',
    '--format',
    '{{.ID}} {{.MemUsage}}',
    ...running.map((c) => c.container),
  ])
  for (const line of stats.trim().split('\n')) {
    const [id, ...usage] = line.split(' ')
    const row = running.find((c) => c.container === id)
    if (row && usage.length && !line.endsWith('/ 0B')) row.memory = usage.join(' ')
  }
}

export async function diagnose(id, execute = run, identify = engine, registry = { readdir, load }) {
  const report = {
    id,
    errors: [],
    stands: [],
    containers: [],
    swap: 'unavailable via Docker stats',
  }
  const records = []
  const entries = await registry.readdir(stateRoot).catch((error) => {
    if (error.code !== 'ENOENT') report.errors.push('Cannot enumerate stand records')
    return []
  })
  for (const entry of entries) {
    if (entry === localDispatchId) continue
    try {
      const m = await registry.load(entry)
      records.push(m)
      report.stands.push({ id: entry, uuid: m.uuid, attempt: m.attempt, lastStage: m.state })
    } catch {
      report.errors.push(`Unreadable or invalid record: ${entry}`)
    }
  }
  const m = records.find((r) => r.id === id)
  if (!m) report.errors.push('Selected stand record missing or invalid')
  else {
    report.watch = localWatchStatus(m)
    report.recordedMobileReady = m.mobilePreview?.ready
    report.compilation = 'unconfirmed'
    report.buildCompletionUnknown =
      Array.isArray(m.builds) && m.builds.some((b) => b?.state === 'pending')
  }
  const signal = globalThis.AbortSignal.timeout(15000)
  const snapshot = identify({ signal })
    .then((current) => containers(records, report, signal, execute, current))
    .catch(() =>
      report.errors.push(signal.aborted ? 'Docker timed out' : 'Docker data unavailable')
    )
  if (m) {
    try {
      report.portal = await portalProbe(m)
    } catch {
      report.errors.push('Invalid preview target')
    }
  }
  await snapshot
  const web = report.containers.find((c) => c.id === id && c.service === 'web')
  if (web) report.checkCompilation = `docker logs --since 2m --tail 40 ${web.container}`
  return report
}
