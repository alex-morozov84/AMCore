import { isDesktopTlsMount } from './desktop-preview-tls.mjs'
import { psqlArguments } from './local-sql.mjs'
export { invocationSql as sql } from './invocation.mjs'
import { resourceCensus } from './resource-census.mjs'
import { createHash } from 'node:crypto'
import { docker, inspect, composeArguments, withDockerEngine } from './docker.mjs'
import { label, validateModel } from './config.mjs'
import { save } from './state.mjs'
import { assertNoSurvivors } from './survivors.mjs'
import { disposeImages } from './image-census.mjs'
import { acceptBuildRisk, assertBuildsResolved, reconcileBuilds } from './build-intent.mjs'

export function owned(m, resource, kind) {
  const tags = resource.Config?.Labels ?? resource.Labels
  if (
    tags?.[label] !== m.uuid ||
    tags['org.amcore.attempt'] !== m.attempt ||
    tags['org.amcore.worktree'] !== m.worktree ||
    tags['com.docker.compose.project'] !== m.project
  ) {
    throw new Error(`Unproved ${kind} ownership`)
  }
  if (kind !== 'container' && !resource.Name?.startsWith(`${m.project}_`))
    throw new Error('Unscoped resource name')
  if (kind === 'container') {
    const service = tags['com.docker.compose.service']
    if (!m.services.includes(service) || resource.HostConfig.NetworkMode === 'host')
      throw new Error('Foreign container service/network')
    // A container inherits its image's labels (the ownership tuple and the Compose
    // project/service), so labels alone cannot show that THIS Compose allocation created
    // it. Labels that Compose sets on containers it creates and an image never carries can.
    const snapshots = [m.snapshot, ...(m.approvedSnapshots ?? [])]
    if (
      !tags['com.docker.compose.container-number'] ||
      !snapshots.includes(tags['com.docker.compose.project.working_dir'])
    )
      throw new Error('Container lacks Compose creation evidence')
    for (const mount of resource.Mounts ?? []) {
      if (
        mount.Type === 'bind' &&
        ![m.snapshot, ...(m.approvedSnapshots ?? [])].some((path) =>
          mount.Source.startsWith(`${path}/docker/`)
        ) &&
        !isDesktopTlsMount(m, tags['com.docker.compose.service'], {
          source: mount.Source,
          target: mount.Destination,
          read_only: mount.RW === false,
        })
      )
        throw new Error('Unapproved mount')
      if (mount.Type === 'volume' && !mount.Name.startsWith(`${m.project}_`))
        throw new Error('Unapproved volume')
    }
  }
}
export async function discover(m, persist = true) {
  return withDockerEngine(m, async (execute) => {
    const { resources } = await resourceCensus(m, execute, owned)
    if (persist) {
      m.resources = resources
      await save(m)
    }
    return resources
  })
}
export function assertNetworkMembership(service, networks, allowed) {
  const ids = Object.values(networks).map((n) => n.NetworkID)
  if (ids.some((id) => id && !allowed.includes(id))) throw new Error('Foreign network membership')
  if (!ids.length || ids.some((id) => !id))
    throw new Error(
      `Missing Docker network ID for ${service}. Check stand status and startup logs.`
    )
}

export async function dataAdmission(m, bootstrap = false, verify) {
  return withDockerEngine(m, async (execute) => {
    const rendered = await execute([...composeArguments(m), 'config', '--format', 'json'], {
      capture: true,
    })
    if (createHash('sha256').update(rendered).digest('hex') !== m.configHash)
      throw new Error('Rendered configuration changed after admission')
    validateModel(m)
    const admitted = m.runToken ? JSON.stringify(m.resources) : undefined
    const { resources: discovered, items } = await resourceCensus(m, execute, owned)
    if (admitted && JSON.stringify(discovered) !== admitted)
      throw new Error('Admitted run resource generation changed')
    m.resources = discovered
    delete m.postgres
    delete m.redis
    for (const network of items.network) {
      if (
        Object.keys(network.Containers ?? {}).some(
          (container) => !m.resources.container.includes(container)
        )
      )
        throw new Error('Foreign attachment to stand network')
    }
    const required = new Set(
      m.runToken && m.fixtureProfile === 'organization-access' ? ['api', 'worker'] : []
    )
    for (const c of items.container) {
      const id = c.Id
      const service = c.Config.Labels['com.docker.compose.service']
      if (m.images?.[service] && c.Image !== m.images[service])
        throw new Error('Source image generation mismatch')
      if (required.has(service) && c.State.Running && m.images?.[service]) required.delete(service)
      const expected = m.model.services[service].environment
      const env = Object.fromEntries(
        c.Config.Env.map((v) => {
          const i = v.indexOf('=')
          return [v.slice(0, i), v.slice(i + 1)]
        })
      )
      for (const [key, value] of Object.entries(expected ?? {}))
        if (env[key] !== String(value)) throw new Error(`Live ${service} environment mismatch`)
      assertNetworkMembership(service, c.NetworkSettings.Networks, m.resources.network)
      for (const mount of c.Mounts ?? [])
        if (mount.Type === 'volume' && !m.resources.volume.includes(mount.Name))
          throw new Error('Mounted volume is not owned')
      const wanted = m.model.services[service].ports ?? []
      const livePorts = c.HostConfig.PortBindings ?? {}
      for (const [port, bindings] of Object.entries(livePorts))
        for (const binding of bindings ?? []) {
          if (
            !wanted.some(
              (p) =>
                `${p.target}/${p.protocol}` === port &&
                p.host_ip === binding.HostIp &&
                String(p.published) === binding.HostPort
            )
          )
            throw new Error('Unexpected live published port')
        }
      if (
        ['postgres', 'redis', 'api'].includes(service) &&
        !Object.values(c.NetworkSettings.Networks).some((n) => n.Aliases?.includes(service))
      )
        throw new Error('Owned service alias absent')
      if (service === 'postgres') m.postgres = id
      if (service === 'redis') m.redis = id
    }
    if (required.size) throw new Error('Missing live access service')
    if (!m.postgres || !m.redis) throw new Error('Owned infra incomplete')
    if (
      !bootstrap &&
      (
        await execute(psqlArguments(m), {
          capture: true,
          input: 'SELECT uuid FROM stand_meta.identity;',
        })
      ).trim() !== m.uuid
    )
      throw new Error('DB marker mismatch')
    // An admitted fixture must still match its target. It has no reason to rewrite the manifest.
    if (verify) await verify()
    else await save(m)
    return items.container
  })
}
// Every entry point (down, recover, the e2e finally, the bind-race retry and closeout)
// goes through here, so a failed or incomplete cleanup is recorded the same way: the
// latest attempt replaces any earlier state, including a stale `purged`. An unresolved
// build is distinguishable from an ordinary removal conflict by `state` and `cleanup.code`.
const unresolvedCodes = ['BUILD_UNRESOLVED', 'BUILD_REASON_REQUIRED']
export async function cleanup(m, purge, { acceptReason } = {}) {
  try {
    await removeOwned(m, purge, acceptReason)
  } catch (error) {
    m.state = unresolvedCodes.includes(error.code) ? 'cleanup-incomplete' : 'cleanup-failed'
    m.cleanup = {
      incomplete: true,
      failedAt: new Date().toISOString(),
      code: error.code,
      reason: error.message,
    }
    await save(m).catch(() => {}) // never mask the original failure
    throw error
  }
}

async function removeOwned(m, purge, acceptReason) {
  await assertNoSurvivors(m)
  await reconcileBuilds(m)
  await discover(m)
  for (const id of m.resources.network) {
    const network = await inspect(m, 'network', id)
    if (
      Object.keys(network.Containers ?? {}).some(
        (container) => !m.resources.container.includes(container)
      )
    )
      throw new Error('Foreign attachment refuses resource removal')
  }
  for (const kind of ['container', 'network', ...(purge ? ['volume'] : [])]) {
    for (const id of m.resources[kind]) {
      const item = await inspect(m, kind, id)
      owned(m, item, kind)
      if (kind === 'network' && Object.keys(item.Containers ?? {}).length)
        throw new Error('Attached network refuses deletion')
      await docker(m, [kind, 'rm', ...(kind === 'container' ? ['-f'] : []), id])
    }
  }
  // Images go last, once no container can reference them. Ordinary `down` and source
  // refresh keep them so a restart stays fast; purge and closeout dispose of them.
  if (purge) await withDockerEngine(m, (execute) => disposeImages(m, execute, save))
  await concludeCleanup(m, purge, acceptReason)
}

async function concludeCleanup(m, purge, acceptReason) {
  const remaining = await discover(m, false)
  if (remaining.container.length || remaining.network.length || (purge && remaining.volume.length))
    throw new Error('Owned resource removal could not be verified')
  await assertNoSurvivors(m)
  m.resources = remaining
  // Acceptance only when the owner passed a reason; without it an unresolved build is
  // reported as unresolved, never as a missing-reason error.
  if (purge && acceptReason !== undefined) await acceptBuildRisk(m, acceptReason)
  // Proved-owned resources are already gone; an unresolved build keeps the record and
  // source for recovery (cleanup() records `cleanup-incomplete`) and never reads as purged.
  if (purge) assertBuildsResolved(m)
  m.state = purge ? 'purged' : 'stopped'
  m.cleanup = { verifiedAt: new Date().toISOString(), purge }
  await save(m)
}
