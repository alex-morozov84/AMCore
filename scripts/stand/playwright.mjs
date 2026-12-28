import { consoleFixture, consoleFixtureLane } from '../e2e-ci-plan.mjs'
import { productAdminE2ePlans } from '../product-admin-e2e-plan.mjs'
import { dataAdmission } from './ownership.mjs'
import { assertCompiledSettings } from './settings-policy.mjs'
import { standDeadline } from '../lib/lighthouse-deadlines.mjs'
import { toolingFingerprint, compiledFingerprint } from '../lighthouse/reuse.mjs'
import { runAuditPhase } from './lighthouse-phase.mjs'
import { setProcessDeadline } from './process.mjs'
import { prepareMfaE2E } from './mfa-e2e.mjs'
import { admitInvocation, endInvocation } from './invocation.mjs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { run, cleanEnvironment } from './process.mjs'
import { relay } from './relay.mjs'
import { directory, save } from './state.mjs'
import { supervise } from './supervisor.mjs'
import { mockEnvironment } from './mock-environment.mjs'
import { allocateControlSocket, disposeControlSocket } from './control-socket.mjs'
import { groupArguments, profileInventory, configuredInventory } from './test-inventory.mjs'

export async function test(m, lane, { token, check }, extra = [], group, auditOnly = false) {
  m.auditOnly = auditOnly
  const mocked = lane === 'mocked'
  const cwd = m.snapshot
  const tmp = `${m.worktree}/.amcore/stands/${m.id}/tmp`
  await mkdir(tmp, { recursive: true, mode: 0o700 })
  await run('pnpm', ['install', '--frozen-lockfile'], {
    cwd,
    env: cleanEnvironment(mocked ? mockEnvironment(m) : {}),
  })
  await run('pnpm', ['--filter', 'shared', 'build'], {
    cwd,
    env: cleanEnvironment(mocked ? mockEnvironment(m) : {}),
  })
  await check(m)
  const proxy = await relay(Object.values(m.origins))
  let close, socket
  try {
    socket = await allocateControlSocket()
    const active = { controlSocket: socket, relay: proxy.url, runToken: token, lane }
    if (process.env.AMCORE_AUDIT_OWNER) {
      active.buildSourceHash = m.buildSourceHash ?? m.sourceHash
      active.auditToolsHash = await toolingFingerprint(m.snapshot)
      active.compiledFingerprint = await compiledFingerprint(m.snapshot)
    }
    await check(m)
    Object.assign(m, active)
    await save(m)
    if (!mocked) {
      await admitInvocation(m, 'e2e')
      await prepareMfaE2E(m)
    }
    close = await supervise(m, token)
    const config = mocked ? 'playwright.config.ts' : `playwright.${lane}.config.ts`
    const options = {
      cwd,
      env: cleanEnvironment({
        ...(mocked ? mockEnvironment(m) : {}),
        TMPDIR: tmp,
        AMCORE_STAND_MANIFEST: join(directory(m.id), 'manifest.json'),
        AMCORE_STAND_TOKEN: token,
      }),
    }
    if (mocked && process.env.AMCORE_LINUX_PROOF_REPORT)
      options.env.PLAYWRIGHT_JSON_OUTPUT_FILE = process.env.AMCORE_LINUX_PROOF_REPORT
    const evidence = process.env.AMCORE_BROWSER_EVIDENCE
      ? JSON.parse(process.env.AMCORE_BROWSER_EVIDENCE)
      : undefined
    const fixture = evidence?.lane === consoleFixtureLane ? consoleFixture(m.worktree) : undefined
    const staffPlan = evidence?.configured ? productAdminE2ePlans[evidence.lane] : undefined
    const staff = staffPlan?.configured ? staffPlan : undefined
    const configured = evidence?.configured && !staff
    if (configured) options.env.AMCORE_CONFIGURED_CASES = '1'
    const checkAccess = async () => {
      if (m.fixtureProfile !== 'organization-access') return
      await assertCompiledSettings(m, true)
      await dataAdmission(m, false, () => check(m))
    }
    await checkAccess()
    const reportFile = join(tmp, 'browser-evidence.json')
    if (evidence) {
      if (fixture) {
        assert.equal(m.fixtureProfile, fixture.name)
        assert.equal(lane, fixture.project)
        assert.deepEqual(extra, fixture.args)
      } else if (staff) {
        assert.equal(m.settingsPolicy, 'preserve')
        assert.equal(m.fixtureProfile, staff.fixture)
        assert.equal(lane, staff.lane)
        assert.deepEqual(extra, staff.files)
      } else assert.equal(m.settingsPolicy, 'preserve', 'S0 evidence requires preserved settings')
      await assertCompiledSettings(m, evidence.configured && !fixture, fixture?.name)
      options.env.AMCORE_BROWSER_REPORT = JSON.stringify({ ...evidence, file: reportFile })
    }
    if (!auditOnly && !group) {
      if (evidence)
        await configuredInventory(
          options,
          lane,
          evidence.expected,
          configured,
          fixture?.args ?? staff?.files
        )
      else await profileInventory(m, lane, options, extra)
    }
    const filters =
      !auditOnly && group
        ? await groupArguments(m, group, options, evidence?.expected, evidence?.configured)
        : []
    if (!auditOnly)
      await run(
        'pnpm',
        [
          '--filter',
          'web',
          'exec',
          'playwright',
          'test',
          `--config=${config}`,
          ...filters,
          ...extra,
        ],
        options
      )
    await checkAccess()
    if (evidence) {
      await assertCompiledSettings(m, evidence.configured && !fixture, fixture?.name)
      const { expected, ...identity } = evidence
      m.browserEvidence = JSON.parse(await readFile(reportFile, 'utf8'))
      assert.deepEqual(m.browserEvidence, { ...identity, observed: expected })
    }
    m.testOutcome = auditOnly ? 'not_run_local_audit' : 'passed'
    if (process.env.AMCORE_AUDIT_OWNER) await runAuditPhase(m, token)
  } catch (error) {
    if (!['passed', 'not_run_local_audit'].includes(m.testOutcome)) m.testOutcome = 'failed'
    throw error
  } finally {
    const epoch = process.env.AMCORE_E2E_EPOCH ?? process.env.AMCORE_AUDIT_EPOCH
    if (epoch !== undefined)
      setProcessDeadline(
        standDeadline(Number(epoch), 'terminate', Boolean(process.env.AMCORE_AUDIT_OWNER))
      )
    endInvocation(m)
    try {
      if (close) await close()
      else await disposeControlSocket(socket)
    } finally {
      await proxy.close()
    }
    if (m.runToken === token) {
      await check(m)
      delete m.controlSocket
      delete m.runToken
      delete m.relay
      await save(m)
    }
  }
}
