import { previewSites } from './preview-addresses.mjs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export function issuer(m, origin) {
  const url = new URL(origin)
  if (!m.mobileNames) url.port = m.ports.login
  return url.origin
}

export async function prepareLogin(m, requested) {
  const desktop = m.topology !== 'host' || process.platform === 'darwin'
  const enabled =
    requested &&
    !m.productStand &&
    !m.mocked &&
    m.purpose === 'preview' &&
    Boolean(m.mobileNames || (m.ports.login && desktop)) &&
    m.fixtureProfile !== 'account-mfa-ui'
  if (Boolean(m.login) !== enabled) delete m.images
  m.login = enabled
  if (!enabled) return
  const src = join(m.snapshot, 'apps/web/src')
  const template = join(m.snapshot, 'docker/testing/stand-login')
  const client = join(src, '_app/stand-login')
  await mkdir(client)
  await copyFile(join(template, 'index.tsx'), join(client, 'index.tsx'))
  const staff = m.sourceSettings['product-admin']?.alias
  const aliases = { product: '', staff, console: m.consoleSlug }
  const map = {}
  for (const site of previewSites(m)) {
    const origin = m.origins[site]
    const alias = aliases[site]
    const page = join(
      src,
      'app/[locale]',
      site === 'staff' ? '(product-admin)' : '',
      alias,
      'stand-login'
    )
    await mkdir(page)
    const entry = site === 'console' ? 'console.tsx' : 'page.tsx'
    await copyFile(join(template, entry), join(page, 'page.tsx'))
    if (!m.mobileNames)
      for (const locale of m.sourceSettings.locales.enabled) {
        const base = origin + (m.localePrefix ? '/' + locale : '')
        map[base + (alias ? '/' + alias : '') + '/stand-login'] = issuer(m, origin)
      }
  }
  await writeFile(join(src, 'shared/lib/csp/development-connections.json'), JSON.stringify(map))
}
