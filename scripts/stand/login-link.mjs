import { inventory } from '../lib/product-admin-placement.mjs'
import { publicRoutePattern } from '../lib/product-admin-edge.mjs'
import { createHash, randomBytes } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { directory, load } from './state.mjs'
import { readOwner } from './lease-status.mjs'
import { processTable } from './process-groups.mjs'
import { assertSettings, sourceSettings } from './settings-policy.mjs'
import { localWatchStatus } from './local-watch-status.mjs'
import { mobileHealth } from './mobile-health.mjs'
import { previewAddresses } from './preview-addresses.mjs'
import { DEMO_EMAILS, DEMO_PASSWORD } from './demo-credentials.mjs'
import { ids } from './organization-roles-sql.mjs'
import { loadFactor } from './operator-totp.mjs'

export const secret = () => randomBytes(32).toString('base64url')
export const digest = (value) => createHash('sha256').update(value).digest('hex')
const file = (m) => directory(m.id) + '/lease/login'
export const readLink = async (m) => JSON.parse(await readFile(file(m), 'utf8'))
export function check(ok) {
  if (!ok) throw new Error('Local preview login unavailable')
}

export async function generation(m) {
  const owner = await readOwner(m.id)
  check(
    m.login &&
      m.state === 'preview-verified' &&
      m.purpose === 'preview' &&
      !m.productStand &&
      owner?.operation === (m.mobileNames ? 'mobile-preview' : 'preview') &&
      processTable().some(
        (p) => p.uid === process.getuid() && p.pid === owner.pid && p.started === owner.birth
      ) &&
      localWatchStatus(m) === 'running'
  )
  await assertSettings(m)
  check(isDeepStrictEqual(m.sourceSettings, await sourceSettings(m.worktree)))
  if (m.mobileNames) {
    const mobile = m.mobilePreview
    check(
      mobile?.ready &&
        mobile.allPanels &&
        mobile.token === owner.token &&
        (await mobileHealth(m)).https === 200
    )
  }
  return digest(
    JSON.stringify([owner.token, m.attempt, m.uuid, m.origins, m.mobilePreview?.address])
  )
}

export function destination(m, area, path, locale) {
  const [route, query, ...rest] = path.split('?')
  const settings = m.exercisedSettings
  const roots = {
    product: '(dashboard)',
    staff: '(product-admin)/' + settings['product-admin'].alias + '/(protected)',
    console: settings['admin-console'].alias + '/(protected)',
  }
  check(Object.hasOwn(roots, area) && settings.locales.enabled.includes(locale))
  const pages = inventory(m.worktree + '/apps/web/src/app/[locale]/' + roots[area])
    .filter((p) => p.path.endsWith('/page.tsx'))
    .map((p) => p.segments)
  check(
    /^\/(?:[\w-]+(?:\/[\w-]+)*)?$/.test(route) &&
      !rest.length &&
      pages.length &&
      new RegExp('^' + publicRoutePattern(pages) + '$').test(route === '/' ? '' : route)
  )
  const params = new globalThis.URLSearchParams(query)
  for (const [key, value] of params)
    check(
      !/token|secret|password|credential|redirect|returnTo|^(code|flow|ticket|next|action|key)$/i.test(
        key
      ) && !/[#\p{Cc}]/u.test(key + value)
    )
  const prefix = m.localePrefix ? '/' + locale : ''
  const base = previewAddresses({ ...m, localePrefix: prefix })[area]
  check(base)
  const { origin } = new URL(base)
  const target = base + (route === '/' ? '' : route) + (params.size ? '?' + params : '')
  const role = area === 'console' ? 'SUPER_ADMIN' : 'USER'
  const account = m.accounts.find((a) => a.role === role)
  check(
    account?.id &&
      !account.pending &&
      account.email === DEMO_EMAILS[role] &&
      account.password === DEMO_PASSWORD
  )
  let org
  if (area === 'staff') {
    const selected = route.match(/^\/organizations\/([\w-]+)/)?.[1]
    const fixture = m.rolesFixture
    const orgs =
      fixture?.complete && fixture.userId === account.id
        ? [1, 2, 3].map((k) => ids(fixture.tag).org(k))
        : m.organization?.userId === account.id && m.organization.role === 'ADMIN'
          ? [m.organization.id]
          : []
    org = selected ?? orgs[0]
    check(org && orgs.includes(org))
  }
  return {
    origin,
    target,
    area,
    locale,
    org,
    id: account.id,
    role,
    entry: origin + prefix + '/stand-login',
  }
}

export async function issueLink(id, value) {
  const m = await load(id)
  const generationId = await generation(m)
  const info = destination(
    m,
    value('--area', 'product'),
    value('--path', '/'),
    value('--locale', m.baseLocale)
  )
  if (info.area === 'console') check(m.operatorMfa && (await loadFactor(m))?.secret)
  const token = secret(),
    hash = digest(token),
    expires = Date.now() + 86400000
  const temp = file(m) + '.' + hash
  await writeFile(temp, JSON.stringify({ generationId, hash, expires, info }), {
    mode: 0o600,
    flag: 'wx',
  })
  await rename(temp, file(m))
  console.log(info.entry + '#' + token + '\nExpires: ' + new Date(expires).toString())
}
