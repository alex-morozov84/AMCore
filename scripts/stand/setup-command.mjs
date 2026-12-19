import { isOrganizationMailFixture, usesResendMailFixture } from './organization-setup-fixture.mjs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

import { fixtureSql } from './local-sql.mjs'
import { docker, inspect } from './docker.mjs'
import { cleanEnvironment, run } from './process.mjs'
import { dataAdmission, owned } from './ownership.mjs'

export function setupFailureResult(output, exit) {
  const statuses = [
    'invalid_input',
    'SETUP_CLOSED',
    'SETUP_BUSY',
    'SETUP_UNCONFIRMED',
    'SETUP_NOT_READY',
    'SETUP_ACCOUNT_UNAVAILABLE',
    'SETUP_EMAIL_UNVERIFIED',
    'SETUP_INTENT_MISMATCH',
    'SETUP_STATE_CHANGED',
  ]
  return {
    exit: Number.isInteger(exit) && exit >= 0 && exit <= 255 ? exit : null,
    status: statuses.includes(output?.status) ? output.status : 'fixture_unavailable',
  }
}

const owner = 'first-admin@e2e.amcore.test'
export async function accountArguments(m, input, query = fixtureSql) {
  if (
    m.fixtureProfile !== 'organization-access' ||
    Object.keys(input).length !== 2 ||
    input.command !== 'account-status' ||
    typeof input.userId !== 'string' ||
    !/^c[a-z0-9]{24}$/.test(input.userId)
  )
    throw new Error('Invalid fixture account')
  const row = await query(m, `SELECT id FROM core.users WHERE "emailCanonical"=:'email';`, {
    email: owner,
  })
  if (row.trim() !== input.userId) throw new Error('Unknown fixture account')
  return ['account-status', '--user-id', input.userId]
}

/** Execute only admitted fixture commands against a pinned, owned runtime image. */
export async function executeSetupCommand(m, input) {
  let previewDiagnostics = false
  previewDiagnostics =
    m.purpose === 'preview' &&
    m.fixtureProfile === 'organization-establishment' &&
    input.command === 'diagnostics' &&
    Object.keys(input).length === 1
  if (!previewDiagnostics && (m.purpose !== 'e2e' || !isOrganizationMailFixture(m)))
    throw new Error('Wrong setup fixture')
  if (usesResendMailFixture(m) && input.command !== 'prepare-account')
    throw new Error('Provisioning fixture allows only prerequisite account preparation')
  await dataAdmission(m)
  const schemas = () => createRequire(join(m.snapshot, 'apps/api/package.json'))('@amcore/shared')
  let args
  const access = m.fixtureProfile === 'organization-access'
  if (
    access &&
    !['prepare-account', 'status', 'account-status', 'bootstrap'].includes(input.command)
  )
    throw new Error('Unsupported access command')
  if (input.command === 'account-status') args = await accountArguments(m, input)
  else if (input.command === 'status' && Object.keys(input).length === 1) args = ['status']
  else if (input.command === 'diagnostics' && Object.keys(input).length === 1) args = []
  else if (input.command === 'prepare-account') {
    const data = schemas().organizationPrepareAccountSchema.parse(input.input)
    if (access && (data.email !== owner || Object.keys(input).length !== 2))
      throw new Error('Invalid fixture owner')
    args = [
      'prepare-account',
      '--email',
      data.email,
      ...(data.locale ? ['--locale', data.locale] : []),
    ]
  } else if (input.command === 'bootstrap') {
    const data = schemas().organizationBootstrapSchema.parse(input.input)
    if (access) {
      if (Object.keys(input).length !== 2) throw new Error('Invalid fixture bootstrap')
      await accountArguments(m, { command: 'account-status', userId: data.adminUserId })
    }
    args = [
      'bootstrap',
      '--name',
      data.name,
      '--slug',
      data.slug,
      '--admin-user-id',
      data.adminUserId,
    ]
  } else throw new Error('Unsupported setup fixture command')
  const candidates = []
  for (const id of m.resources.container) {
    const container = await inspect(m, 'container', id)
    if (container.Config.Labels['com.docker.compose.service'] !== 'api') continue
    owned(m, container, 'container')
    if (container.Image !== m.images.api) throw new Error('Setup command image changed')
    candidates.push(container.Id)
  }
  if (candidates.length !== 1) throw new Error('Owned API identity unavailable')
  if (input.command === 'diagnostics') {
    // Fixed subprocess probes exercise runner packaging, safe errors and natural resource closure.
    // No caller-supplied environment, command, endpoint or database is accepted.
    const program = `const {spawnSync}=require('node:child_process');
      const run=(args,env)=>{const r=spawnSync(process.execPath,['dist/cli/organization-setup.js',...args],{env,encoding:'utf8',timeout:10000,maxBuffer:16384});
        if(r.error||r.signal)throw new Error('probe failed');return {exit:r.status,output:JSON.parse(r.stdout)}};
      const invalid=run(['prepare-account','--password','<fake-probe-password>'],process.env);
      const unavailable=run(['status'],{...process.env,DATABASE_URL:'postgresql://fixture:fixture@127.0.0.1:1/unavailable'});
      process.stdout.write(JSON.stringify({invalid,unavailable}));`
    return JSON.parse(
      await docker(m, ['exec', '-i', candidates[0], 'node', '-e', program], { capture: true })
    )
  }
  // Capture only the existing bounded CLI JSON contract, including nonzero exits.
  // Never forward arbitrary subprocess stderr or a failed command's full output.
  const program = `const {spawnSync}=require('node:child_process');
    const r=spawnSync(process.execPath,['dist/cli/organization-setup.js',...process.argv.slice(1)],
      {encoding:'utf8',timeout:20000,maxBuffer:16384});
    if(r.error||r.signal)throw new Error('fixture command unavailable');
    process.stdout.write(JSON.stringify({exit:r.status,output:JSON.parse(r.stdout)}));`
  const output = await docker(m, ['exec', '-i', candidates[0], 'node', '-e', program, ...args], {
    capture: true,
  })
  if (Buffer.byteLength(output) > 16384) throw new Error('Invalid command output')
  const result = JSON.parse(output)
  if (result.exit !== 0) {
    const error = new Error('Owned setup command refused')
    error.fixtureFailure = setupFailureResult(result.output, result.exit)
    throw error
  }
  if (input.command === 'account-status') {
    const { userId, emailVerified, state } = result.output
    if (userId !== input.userId || typeof emailVerified !== 'boolean' || typeof state !== 'string')
      throw new Error('Invalid account status')
    return { userId, emailVerified, state }
  }
  return result.output
}

if (process.argv[1] === import.meta.filename) {
  try {
    const m = JSON.parse(
      await run(process.execPath, [`${import.meta.dirname}/active.mjs`], {
        capture: true,
        env: cleanEnvironment({
          AMCORE_STAND_MANIFEST: process.env.AMCORE_STAND_MANIFEST,
          AMCORE_STAND_TOKEN: process.env.AMCORE_STAND_TOKEN,
        }),
      })
    )
    let input = ''
    for await (const chunk of process.stdin) {
      input += chunk
      if (input.length > 4096) throw new Error('oversize')
    }
    process.stdout.write(JSON.stringify(await executeSetupCommand(m, JSON.parse(input))))
  } catch (error) {
    process.stderr.write(
      JSON.stringify(error.fixtureFailure ?? setupFailureResult(null, null)) + '\n'
    )
    process.exitCode = 1
  }
}
