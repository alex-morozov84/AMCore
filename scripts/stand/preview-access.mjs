import { createRequire } from 'node:module'
import { stat } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { dirname, sep } from 'node:path'
import * as config from '../lib/settings-files.mjs'
import { assertPreserveRequest, assertSharedSettings } from './settings-policy.mjs'
import { root } from './state.mjs'
import { assertSnapshotAccess } from './snapshot.mjs'
import { productAdminProfiles } from './product-admin-source.mjs'
import { closedSignupOAuthProfile } from './apple-oauth-fixture.mjs'

export const standardFixtures = [
  'console-summary',
  closedSignupOAuthProfile,
  'organization-setup',
  'organization-access',
  'organization-shop',
  'organization-provisioning',
  'product-admin-oauth-path',
  ...productAdminProfiles,
]

const organization = ['default', 'user', 'organization', 'member-api-keys', 'organization-creation']
const panel = [
  'organization-establishment',
  'notification-work',
  'ai-run-control',
  'scheduled-jobs',
  'integrations',
  'login-diagnostics',
  'support-mail',
]
export const standardProfiles = [
  ...organization,
  ...panel,
  'organization-roles',
  'client-ip',
  'account-mfa-ui',
  'passkeys-user',
  'product-admin-three-host',
  'product-admin-console-path',
]

export function checkStandard(profile, mobile, access, consoleEnabled, https) {
  const fail = (reason) => {
    throw new Error(`Preview ${profile} requires ${reason}. Use stand up without demo data.`)
  }
  if (!standardProfiles.includes(profile)) throw new Error('Unknown preview profile')
  if (access.signup.mode === 'closed') fail('public signup')
  const needsOrg = organization.includes(profile) || (mobile && profile === 'passkeys-user')
  if (needsOrg && access.organizationCreation.mode === 'closed') fail('organization creation')
  if (mobile && !['default', 'user', 'passkeys-user'].includes(profile)) fail('a desktop preview')
  if (panel.includes(profile) && !consoleEnabled) fail('the enabled Console')
  if (profile === 'passkeys-user' && !https) fail('HTTPS')
}

export async function productModule() {
  const url = new URL('./product-preview.mjs', import.meta.url)
  url.search = (await stat(url)).mtimeMs
  return import(url.href)
}

function checkBuild(settings) {
  const require = createRequire(root + '/apps/web/package.json')
  try {
    const dist = dirname(require.resolve('@amcore/shared')) + sep
    for (const file of Object.keys(require.cache))
      if (file.startsWith(dist)) delete require.cache[file]
    assertSharedSettings(root, require('@amcore/shared'), settings)
  } catch {
    throw new Error('For preview, run pnpm --filter @amcore/shared build')
  }
}

export async function checkedAccess(recorded, advice) {
  const access = config.readProductAccess(root)
  if (recorded) await assertSnapshotAccess(recorded.snapshot, access, advice)
  return access
}

export async function selection({ use, profile, lane = 'real-stack', mobile, policy }, recorded) {
  const purpose = use === 'e2e' ? 'e2e' : 'preview'
  const advice = use === 'local' ? 'Use a separate checkout' : 'Use a fresh ID'
  if (recorded && (recorded.state === 'purged' || recorded.purpose !== purpose || recorded.mocked))
    throw new Error(`Stand purpose or state is incompatible. ${advice}`)
  const settings = {
    locales: config.readLocaleSettings(root),
    'admin-console': config.readAdminConsoleSettings(root),
    'product-admin': config.readProductAdminPlacement(root),
  }
  const access = await checkedAccess(recorded, advice)
  const consoleEnabled = settings['admin-console'].mode !== 'disabled'
  const staff = settings['product-admin'].mode === 'host'
  const topology = staff || settings['admin-console'].mode === 'host' ? 'host' : 'path'
  let product
  if (use === 'preview' && standardProfiles.includes(profile)) {
    const https = mobile || lane !== 'real-stack' || topology === 'host'
    checkStandard(profile, mobile, access, consoleEnabled, https)
    if (profile === 'client-ip' && https) throw new Error('Client IP preview requires path mode')
  } else {
    const module = await productModule()
    if (use === 'local') profile = module.localProfile
    if (use === 'local' && profile === undefined) {
      if (recorded?.productStand || recorded?.fixtureProfile)
        throw new Error(`Local profile changed. ${advice}`)
      return { settings, access }
    }
    const entry = module.productProfiles.get(profile)
    if (
      !/^[a-z][a-z0-9-]{0,79}$/.test(profile) ||
      standardProfiles.includes(profile) ||
      standardFixtures.includes(profile) ||
      (use !== 'e2e' && lane !== 'real-stack') ||
      (use === 'e2e' ? entry?.e2e !== lane || !staff : typeof entry?.[use] !== 'function')
    )
      throw new Error(`Unknown or unavailable ${use} profile`)
    const snapshotOnly = use === 'preview' && entry.snapshotOnly === true
    const ready = [entry.verifyMobile, entry.printMobile].every((fn) => typeof fn === 'function')
    if (mobile && (snapshotOnly || !ready))
      throw new Error('Product phone access needs Watch and verified panel sign-in')
    const web = use === 'preview' && entry.previewUI === true
    product = { use, snapshotOnly, capture: entry.capture === true, web }
  }
  policy ??=
    product || (lane === 'real-stack' && (mobile || ['default', 'user'].includes(profile)))
      ? 'preserve'
      : 'variant'
  if (product && policy !== 'preserve') throw new Error('Product profiles preserve settings')
  assertPreserveRequest(policy, product ? undefined : profile, topology, { topology })
  if (
    recorded &&
    ((recorded.fixtureProfile ?? 'default') !== profile ||
      (recorded.settingsPolicy && recorded.settingsPolicy !== policy) ||
      !isDeepStrictEqual(recorded.productStand, product) ||
      !!recorded.mobileNames !== !!mobile ||
      (policy === 'preserve' && !isDeepStrictEqual(recorded.sourceSettings, settings)))
  )
    throw new Error(`Stand profile or settings changed. ${advice}`)
  if (use !== 'e2e') checkBuild(settings)
  return { profile, policy, product, settings, access }
}

export async function confirmSelection(request, selected, m) {
  if (!isDeepStrictEqual(selected, await selection(request, m)))
    throw new Error('Stand selection or access settings changed. Start again')
}
