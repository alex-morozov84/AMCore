import { waitForResourcePhase } from '../resources/scope.mjs'
import { prepareDesktopPreviewTls } from './desktop-preview-tls.mjs'
import { assertSettings } from './settings-policy.mjs'
import { isOrganizationMailFixture } from './organization-setup-fixture.mjs'
import { initializeMarker } from './bootstrap-marker.mjs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { compose, composeArguments, docker, inspect, withDockerEngine } from './docker.mjs'
import { builtServices, configuration } from './config.mjs'
import { dataAdmission, cleanup } from './ownership.mjs'
import { assertBuildsResolved, reconcileBuilds, runBuild } from './build-intent.mjs'
import { save } from './state.mjs'
import { pullMigratorBase, pullWithRetry } from './registry-pull.mjs'
import { builtImageIds } from './image-census.mjs'
import { standCancellationSignal } from './process.mjs'

// The stand purges itself after a failed start, which removes the containers and
// their logs. Print a bounded tail first so an unhealthy service can be diagnosed.
async function reportUnhealthyServices(m, services) {
  try {
    const logs = await compose(m, ['logs', '--no-color', '--tail', '80', ...services], {
      capture: true,
    })
    process.stderr.write(`Application services did not become healthy. Last log lines:\n${logs}\n`)
  } catch (error) {
    process.stderr.write(`Could not read service logs: ${error.message}\n`)
  }
}

export async function start(m, checkLease) {
  const signal = standCancellationSignal()
  const checkLoad = m.watchExpected && m.purpose === 'preview'
  await assertSettings(m)
  await reconcileBuilds(m)
  assertBuildsResolved(m)
  // A changed source rebuild must not admit previous application image IDs.
  // Preserve only the already-owned volumes, then recreate the local services.
  if (!m.images && m.resources?.container?.length) await cleanup(m, false)
  m.desktopTls =
    process.platform === 'darwin' &&
    m.purpose === 'preview' &&
    m.topology === 'host' &&
    !m.mobileNames
  if (m.desktopTls) await prepareDesktopPreviewTls(m)
  await configuration(m)
  m.state = 'configured'
  await save(m)
  if (!m.images) {
    const dockerfile = await readFile(join(m.snapshot, 'apps/api/Dockerfile'), 'utf8')
    await pullMigratorBase(dockerfile, (args) => docker(m, args, { capture: true }))
  }
  await pullWithRetry(() => compose(m, ['pull', '--quiet', 'postgres', 'redis'], { capture: true }))
  await compose(m, ['up', '-d', '--wait', '--no-deps', 'postgres', 'redis'])
  if (m.fixtureProfile === 'client-ip') {
    const { clientIpPeer } = await import('./client-ip-fixture.mjs')
    await clientIpPeer(m)
    await configuration(m)
  }
  await initializeMarker(m)
  m.markerInitialized = true
  m.state = 'infrastructure-ready'
  await save(m)
  if (!m.images) {
    if (checkLoad) await waitForResourcePhase('Docker build', signal)
    await withDockerEngine(m, (execute) =>
      runBuild(
        m,
        () => execute([...composeArguments(m), 'build', ...builtServices], { build: true }),
        async (draft) => {
          // Queue registration may wait for SQLite. Check the lease again before
          // marking the attempt pending and before recording its result.
          await checkLease(m, false)
          await save(draft)
        }
      )
    )
    signal.throwIfAborted()
    m.images = await withDockerEngine(m, (execute) => builtImageIds(m, execute))
    await configuration(m)
    await save(m)
  }
  await dataAdmission(m)
  await compose(m, ['up', '--no-deps', '--exit-code-from', 'migrate', 'migrate'])
  await dataAdmission(m)
  if (!m.catalogInitialized) await compose(m, ['run', '--rm', '--no-deps', 'seed'])
  m.catalogInitialized = true
  await save(m)
  await dataAdmission(m)
  m.state = 'migrated'
  await save(m)
  if (m.fixtureProfile === 'notification-work')
    await compose(m, ['up', '-d', '--wait', '--no-deps', 'notification-provider'])
  if (isOrganizationMailFixture(m))
    await compose(m, ['up', '-d', '--wait', '--no-deps', 'mail-capture'])
  if (m.fixtureProfile === 'console-summary')
    await compose(m, ['up', '-d', '--no-deps', 'summary-source', 'summary-grafana'])
  const applicationServices = ['api', 'worker', 'web', ...(m.topology === 'host' ? ['caddy'] : [])]
  if (checkLoad) await waitForResourcePhase('service startup', signal)
  try {
    await compose(m, ['up', '-d', '--wait', '--no-deps', ...applicationServices])
  } catch (error) {
    await reportUnhealthyServices(m, applicationServices)
    throw error
  }
  await dataAdmission(m)
  if (m.topology === 'host' && !m.desktopTls) {
    for (const id of m.resources.container) {
      const c = await inspect(m, 'container', id)
      if (c.Config.Labels['com.docker.compose.service'] !== 'caddy') continue
      m.caFile = `${m.worktree}/.amcore/stands/${m.id}/root.crt`
      const cert = await docker(
        m,
        ['exec', id, 'cat', '/data/caddy/pki/authorities/local/root.crt'],
        { capture: true }
      )
      await writeFile(m.caFile, cert, { mode: 0o600 })
    }
  }
  m.state = 'app-ready'
  await save(m)
}
