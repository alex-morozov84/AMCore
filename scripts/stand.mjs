import { fullPreview, missingOperatorMfa } from './stand/operator-mfa.mjs'
import { previewAddresses, previewOrigins } from './stand/preview-addresses.mjs'
import { registerGroup, releaseStandStartup, withResources } from './resources/scope.mjs'
import { isMobileOwner, managedMobilePreview, stopMobileOwner } from './stand/mobile-owner.mjs'
import { mobileHealth } from './stand/mobile-health.mjs'
import { engine } from './stand/docker.mjs'
import { assertMobileInterface, startMobilePreview } from './stand/mobile-preview.mjs'
import { watchStand } from './stand/watch.mjs'
import { localWatchStatus } from './stand/local-watch-status.mjs'
import { localSummary } from './stand/local-summary.mjs'
import { localDispatchId } from './stand/local-dispatch.mjs'
import { closedSignupOAuthProfile } from './stand/apple-oauth-fixture.mjs'
import { preservedTopology } from './stand/settings-policy.mjs'
import { projectChoices } from './stand/project.mjs'
import { standDeadline } from './lib/lighthouse-deadlines.mjs'
import { productAdminProfiles } from './stand/product-admin-source.mjs'
import { snapshot } from './stand/snapshot.mjs'
import { refresh } from './stand/refresh.mjs'
import { randomUUID } from 'node:crypto'
import { create } from './stand/create.mjs'
import { root, directory, validId, load, lease, save } from './stand/state.mjs'
import { boot } from './stand/boot.mjs'
import { reconcileBuilds } from './stand/build-intent.mjs'
import { cleanup, dataAdmission } from './stand/ownership.mjs'
import { test } from './stand/playwright.mjs'
import {
  stopChildren,
  drainActiveBuild,
  standCancellationSignal,
  setJournal,
  requestCancellation,
  allowCleanup,
  setProcessDeadline,
} from './stand/process.mjs'

const [action = 'help', ...args] = process.argv.slice(2)
const value = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback)
const flags = args.slice(0, args.includes('--') ? args.indexOf('--') : args.length)
const diagnostics = flags.some((arg) => arg === '--diagnostics' || arg.startsWith('--diagnostics='))
if (
  diagnostics &&
  (action !== 'status' ||
    args.length !== 3 ||
    !flags.includes('--diagnostics') ||
    !flags.includes('--id') ||
    !value('--id') ||
    !validId(value('--id')) ||
    value('--id')?.startsWith('--'))
)
  throw new Error('Use pnpm stand status --id ID --diagnostics')
const lane = value('--lane', 'real-stack')
const group = value('--ci-group')
const fixture = value('--fixture')
const settingsPolicy = value(
  '--settings-policy',
  action === 'preview' &&
    (args.includes('--mobile-ip') || ['default', 'user'].includes(value('--profile', 'default'))) &&
    lane === 'real-stack'
    ? 'preserve'
    : 'variant'
)
if (!['preserve', 'variant'].includes(settingsPolicy)) throw new Error('Invalid settings policy')
const mobileIp = value('--mobile-ip')
const installPreviewCa = args.includes('--install-preview-ca')
if (installPreviewCa && (action !== 'preview' || process.platform !== 'darwin'))
  throw new Error('--install-preview-ca requires a macOS preview')
const mobileNames = action === 'preview' && Boolean(mobileIp)
if (args.includes('--mobile-ip') && (!mobileIp || !['preview', 'recover'].includes(action)))
  throw new Error('--mobile-ip requires preview or recover and a private IPv4 address')
if (args.includes('--mobile-ip')) assertMobileInterface(mobileIp)
if (mobileNames && !['default', 'user', 'passkeys-user'].includes(value('--profile', 'default')))
  throw new Error('Unsupported network preview profile.')
if (mobileIp && process.platform !== 'darwin')
  throw new Error('Managed Wi-Fi access requires macOS')
const auditOnly = args.includes('--audit-only')
const reuseAudit = args.includes('--reuse-audit')
if (reuseAudit && (!auditOnly || process.env.CI === 'true'))
  throw new Error('Audit reuse is local-only')
const auditOwner = process.env.AMCORE_AUDIT_OWNER
if (auditOnly && (!auditOwner || process.env.CI === 'true'))
  throw new Error('Audit-only requires explicit local audit dispatcher')
const epoch = process.env.AMCORE_E2E_EPOCH ?? process.env.AMCORE_AUDIT_EPOCH
if (epoch !== undefined)
  setProcessDeadline(standDeadline(Number(epoch), 'prepare', Boolean(auditOwner)))
const edge = value('--edge')
if (
  edge &&
  (!['nginx', 'caddy'].includes(edge) || action !== 'e2e' || lane !== 'product-admin-real-stack')
)
  throw new Error('--edge nginx|caddy requires product-admin-real-stack E2E')
if (
  args.includes('--fixture') &&
  (![
    'console-summary',
    closedSignupOAuthProfile,
    'organization-setup',
    'organization-access',
    'organization-shop',
    'organization-provisioning',
    'product-admin-oauth-path',
    ...productAdminProfiles,
  ].includes(fixture) ||
    action !== 'e2e' ||
    lane === 'mocked')
)
  throw new Error('Only organization fixtures on fresh Docker E2E are supported')
if (
  fixture === 'organization-access' &&
  (action !== 'e2e' ||
    JSON.stringify(args) !==
      JSON.stringify([
        '--lane',
        'real-stack',
        '--fixture',
        'organization-access',
        '--',
        'organization-access.spec.ts',
      ]))
)
  throw new Error('Use the exact organization-access real-stack invocation')
if (fixture === closedSignupOAuthProfile && lane !== 'console-real-stack')
  throw new Error('Closed signup OAuth fixture requires the Console host lane')
if (fixture === 'product-admin-oauth-path' && lane !== 'real-stack')
  throw new Error('Path OAuth fixture requires the real-stack lane')
if (fixture && group)
  throw new Error('A closed-signup fixture cannot run registration-dependent CI groups')
if (group && (lane !== 'real-stack' || !['standard', 'disruptive'].includes(group)))
  throw new Error('Invalid E2E CI group')
const lanes = ['mocked', 'real-stack', 'product-admin-real-stack']
if (lane === 'product-admin-real-stack' && fixture && !productAdminProfiles.includes(fixture))
  throw new Error('Staff lane requires a staff fixture')
if (productAdminProfiles.includes(fixture) && lane !== 'product-admin-real-stack')
  throw new Error('Staff fixture requires the staff lane')
let topology
if (lane === 'product-admin-real-stack') topology = 'host'
lanes.push('console-real-stack')
if (lane === 'console-real-stack') topology = 'host'
if (settingsPolicy === 'preserve' && ['up', 'preview', 'e2e'].includes(action))
  topology = preservedTopology(lane, await projectChoices(root), fixture)
const id = value('--id', action === 'e2e' ? `e2e-${randomUUID()}` : 'preview')
if (id === localDispatchId) throw new Error('Use pnpm local recover for the local dispatcher')
// Explicit risk acceptance for a build whose Docker export is not proved finished;
// recorded in the manifest as acceptance, never as proof (see local-stands guide).
const cleanupOptions = { acceptReason: value('--accept-unresolved-build') }
let interrupted = false
let draining = false
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(signal, async () => {
    // Concurrent mobile down commands request the same stop by SIGTERM.
    if (draining && isMobileOwner && signal === 'SIGTERM') return
    const first = !interrupted
    interrupted = true
    requestCancellation()
    process.exitCode = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 }[signal]
    try {
      if (
        first &&
        epoch === undefined &&
        process.env.GITHUB_ACTIONS !== 'true' &&
        ['up', 'preview'].includes(action) &&
        drainActiveBuild()
      ) {
        draining = true
        console.error(
          `Stand ${id}: waiting for the current build. Application startup cancelled. ${isMobileOwner ? 'SIGINT forces interruption.' : 'Signal again to force interruption.'} Docker may require recovery.`
        )
        return
      }
      await stopChildren()
    } catch (error) {
      console.error(`Cancellation incomplete; retain lease/recovery: ${error.message}`)
    }
  })
async function execute() {
  if (action === 'help') {
    console.log(
      `pnpm stand up|preview|e2e|status|list|down|recover|closeout [--id ID] [--purge] [--accept-unresolved-build "<reason>"]\nstatus --id ID --diagnostics\npreview --mobile-ip <Mac Wi-Fi IPv4>\ne2e --lane ${lanes.join('|')}\nManaged local stands; never owner .env. Manual host package commands are outside these guards.`
    )
    return
  }
  if (diagnostics) {
    const { diagnose } = await import('./stand/diagnostics.mjs')
    const report = await diagnose(id)
    console.log(JSON.stringify(report, null, 2))
    if (report.errors.length) process.exitCode = 1
    return
  }
  if (action === 'list') {
    const { list } = await import('./stand/list.mjs')
    await list()
    return
  }
  if (action === 'status') {
    const m = await load(id)
    console.log(
      JSON.stringify(
        {
          id,
          state: m.state,
          watch: localWatchStatus(m),
          ...(m.mobileNames && { mobile: await mobileHealth(m, true) }),
          origins: m.mobileNames
            ? Object.fromEntries(
                Object.entries(m.origins).filter(([, url]) =>
                  previewOrigins(m).some((origin) => origin.origin === url)
                )
              )
            : m.origins,
          ...(m.mobileNames && m.exercisedSettings && { screens: previewAddresses(m) }),
          sourceHash: m.sourceHash,
          stale: (await snapshot(m.worktree)) !== m.sourceHash,
        },
        null,
        2
      )
    )
    return
  }
  if (action === 'code') {
    const { printOperatorCode } = await import('./stand/operator-code.mjs')
    await printOperatorCode(await load(id))
    return
  }
  if (action === 'closeout') {
    const { closeout } = await import('./stand/closeout.mjs')
    await closeout()
    return
  }
  if (action === 'recover') {
    const { recover } = await import('./stand/recovery.mjs')
    const purge = args.includes('--purge')
    const m = await load(id)
    const address = mobileIp ?? m.mobilePreview?.address
    if (mobileIp && (!m.mobilePreview || purge))
      throw new Error('--mobile-ip requires a managed mobile recovery without purge')
    // Every mobile profile includes the enabled Console. A legacy stand can
    // still release its lease and keep its volumes even if its old IP is gone.
    const stopOnly = !purge && address && missingOperatorMfa(m)
    if (!purge && address && !stopOnly) {
      try {
        assertMobileInterface(address)
      } catch {
        throw new Error(
          'Recorded mobile IP is unavailable; pass --mobile-ip with the current private IPv4 address'
        )
      }
    }
    await recover(id, purge, { ...cleanupOptions, expected: m })
    if (stopOnly) {
      console.log(
        'Stand stopped with data retained. Operator MFA unavailable. Use a fresh preview ID.'
      )
      return
    }
    if (!purge && address) {
      const options = [
        '--lane',
        m.mobilePreview.lane,
        '--settings-policy',
        m.settingsPolicy,
        '--profile',
        m.fixtureProfile ?? 'default',
        '--mobile-ip',
        address,
      ]
      await withResources('stand-preview', () =>
        managedMobilePreview(
          id,
          options,
          address,
          m.settingsPolicy,
          m.mobilePreview.lane,
          standCancellationSignal()
        )
      )
    }
    return
  }
  if (!['up', 'preview', 'e2e', 'down'].includes(action)) throw new Error('Unknown stand action')
  if (!lanes.includes(lane)) throw new Error('Unknown lane')
  if (action !== 'e2e' && lane === 'mocked') throw new Error('Mocked lane is e2e-only')
  if (args.includes('--proxy-smoke') && topology !== 'host')
    throw new Error('Proxy smoke unavailable in this fork')
  if (mobileNames && !isMobileOwner)
    return managedMobilePreview(id, args, mobileIp, settingsPolicy, lane, standCancellationSignal())
  const stoppedOwner =
    action === 'down' && !args.includes('--orphan')
      ? await stopMobileOwner(id, standCancellationSignal())
      : undefined
  standCancellationSignal().throwIfAborted()
  const watch =
    action === 'preview' || (action === 'up' && Boolean(value('--local-dispatch-token')))
  if (action === 'preview') await engine({ watch: true })
  const held = await lease(id, isMobileOwner && mobileNames ? 'mobile-preview' : action).catch(
    (error) => {
      if (action !== 'down') throw error
      throw new Error(`${error.message}. Stop Watch in its terminal first if it is running.`, {
        cause: error,
      })
    }
  )
  setJournal(`${root}/.amcore/stands/${id}/lease/children.json`)
  let m, mobile
  try {
    if (action === 'down') {
      m = await load(id, args.includes('--orphan'))
      standCancellationSignal().throwIfAborted()
      if (
        stoppedOwner &&
        ((m.mobilePreview && m.mobilePreview.token !== stoppedOwner.token) ||
          m.uuid !== stoppedOwner.uuid ||
          m.attempt !== stoppedOwner.attempt)
      )
        throw new Error('Mobile preview allocation changed; retry down')
      await cleanup(m, args.includes('--purge'), cleanupOptions)
      return
    }
    const existing = await load(id).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (existing) {
      if (
        action === 'preview' &&
        (existing.fixtureProfile ?? 'default') !==
          value('--profile', existing.fixtureProfile ?? 'default')
      )
        throw new Error('Preview profile changed; use a fresh stand ID')
      if (mobileNames !== Boolean(existing.mobileNames))
        throw new Error('Mobile hostnames require a fresh stand ID')
      if (fixture) throw new Error('Organization setup fixture requires a fresh stand ID')
      if (Boolean(existing.mocked) !== (lane === 'mocked'))
        throw new Error('Cannot switch a recorded stand between mocked and Docker lanes')
      if (action === 'e2e' && existing.purpose !== 'e2e')
        throw new Error('E2E cannot mutate a preview stand')
      if (action !== 'e2e' && existing.purpose !== 'preview')
        throw new Error('Preview requires a preview-purpose stand')
      if (action === 'e2e' && (existing.topology === 'host') !== (topology === 'host'))
        throw new Error('E2E topology does not match selected lane')
      if (existing.state === 'purged') throw new Error('Purged ID; select a fresh stand ID')
      if (settingsPolicy === 'preserve' && !existing.settingsPolicy)
        throw new Error('Legacy stand has no settings policy; use a fresh stand ID for preserve')
      if (existing.settingsPolicy && existing.settingsPolicy !== settingsPolicy)
        throw new Error('Cannot switch the settings policy of an existing stand')
      if (action === 'preview') fullPreview(existing)
      m = existing
      if (lane !== 'mocked' && !['stopped', 'allocated', 'configured'].includes(m.state))
        await dataAdmission(m)
      if (reuseAudit) {
        const { refreshAuditTools } = await import('./lighthouse/reuse.mjs')
        m = await refreshAuditTools(id, root)
      } else await refresh(m)
    } else
      m = await create(
        id,
        action === 'e2e' ? 'e2e' : 'preview',
        topology,
        action === 'e2e' && lane === 'mocked',
        action === 'preview'
          ? value('--profile', 'default')
          : (fixture ??
              (lane === 'product-admin-real-stack' ? 'product-admin-three-host' : undefined)),
        (allocated) => {
          m = allocated
        },
        settingsPolicy,
        mobileNames && 'flat'
      )
    if (watch !== Boolean(m.watchExpected)) delete m.images
    if (isMobileOwner && mobileNames)
      m.mobilePreview = {
        address: mobileIp,
        lane,
        token: held.token,
        ready: false,
        allPanels: true,
      }
    m.watchExpected = watch
    if (lane !== 'mocked') await boot(m, !existing)
    if (interrupted) throw new Error('Interrupted startup')
    if (action === 'e2e') {
      const extra = args.includes('--') ? args.slice(args.indexOf('--') + 1) : []
      if (extra.some((arg) => /^(--config|--output|--global)/.test(arg)))
        throw new Error('Managed configuration cannot be overridden')
      let handled = false
      if (edge === 'nginx') {
        if (extra.length && (extra.length !== 1 || extra[0] !== 'product-admin-edge.spec.ts'))
          throw new Error('Nginx wire smoke accepts only its dedicated edge scenario')
        const { productAdminNginxSmoke } = await import('./stand/product-admin-nginx-smoke.mjs')
        await productAdminNginxSmoke(m)
        handled = true
      }
      if (edge === 'caddy') {
        if (extra.length) throw new Error('Caddy wire smoke takes no test arguments')
        const { productAdminCaddySmoke } = await import('./stand/product-admin-caddy-smoke.mjs')
        await productAdminCaddySmoke(m)
        handled = true
      }
      if (args.includes('--proxy-smoke')) {
        if (lane !== 'console-real-stack') throw new Error('Proxy smoke requires host lane')
        const { proxySmoke } = await import('./stand/proxy-smoke.mjs')
        await proxySmoke(m)
        handled = true
      }
      if (!handled) await test(m, lane, held.token, extra, group, auditOnly)
    } else if (action === 'preview') {
      const { preview } = await import('./stand/preview.mjs')
      if (installPreviewCa && !m.desktopTls && !mobileIp)
        throw new Error('--install-preview-ca requires an HTTPS preview')
      if (m.desktopTls) {
        const { checkMacPreviewTrust } = await import('./stand/preview-trust.mjs')
        for (const url of previewOrigins(m))
          await checkMacPreviewTrust({
            url: url.origin,
            root: m.caFile,
            install: installPreviewCa,
          })
      }
      await preview(m, m.fixtureProfile ?? 'default')
    } else if (watch) console.log(localSummary(m))
    else console.log(`Stand ${id}: ${m.origins.product}`)
    if (watch)
      await watchStand(m, async () => {
        standCancellationSignal().throwIfAborted()
        if (mobileIp) {
          console.warn(
            'Trusted networks only. Anyone with the demo password can change demo organization data.'
          )
          mobile = await startMobilePreview(m, mobileIp)

          await mobile.verify()
          const { checkMacPreviewTrust } = await import('./stand/preview-trust.mjs')
          for (const url of previewOrigins(m))
            await checkMacPreviewTrust({
              url: url.origin,
              root: mobile.authority.root,
              install: installPreviewCa,
            })
          console.log(`Mobile portal: ${m.origins.product}${m.localePrefix}`)
          console.log(`Preview CA: ${mobile.authority.root}`)
          console.log(`Preview CA SHA-256: ${mobile.authority.fingerprint}`)
          const { writeDeviceSetup } = await import('./stand/preview-device-setup.mjs')
          const setup = await writeDeviceSetup(mobile.authority, directory(m.id))
          console.log(`Android CA: ${setup.android}`)
          console.log(`iPhone CA profile: ${setup.iphone}`)
          standCancellationSignal().throwIfAborted()
          if (m.mobilePreview?.token !== held.token || localWatchStatus(m) !== 'running')
            throw new Error('Mobile preview lost its owner or Watch during startup')
          m.mobilePreview.ready = true
          await save(m)
        }
        await releaseStandStartup()
        return mobile
      })
  } finally {
    await mobile?.close()
    await stopChildren()
    allowCleanup()
    if (epoch !== undefined)
      setProcessDeadline(standDeadline(Number(epoch), 'cleanup', Boolean(auditOwner)))
    let cleanupError
    if (m) {
      try {
        if (action === 'e2e' && lane !== 'mocked') await cleanup(m, !auditOnly)
        else if (action !== 'down') {
          const current = await load(id)
          if (current.uuid === m.uuid && current.attempt === m.attempt)
            await reconcileBuilds(current)
          else cleanupError = new Error('Stand allocation changed; retry recovery')
        }
      } catch (e) {
        cleanupError = e
      }
    }
    setJournal(undefined)
    await held.release()
    if (cleanupError) {
      console.error(`Cleanup failed: ${cleanupError.message}`)
      if (!interrupted) process.exitCode = 1
    }
  }
}
async function launch() {
  if (isMobileOwner) await registerGroup()
  if (['up', 'preview', 'e2e'].includes(action)) return withResources(`stand-${action}`, execute)
  return execute()
}

launch().catch((error) => {
  if (interrupted) {
    if (error !== standCancellationSignal().reason && error.message !== 'Stand interrupted')
      console.error(error.message)
    return
  }
  console.error(error.message)
  process.exitCode = error.exitCode ?? 1
})
