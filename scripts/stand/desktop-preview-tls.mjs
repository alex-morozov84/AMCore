import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ensurePreviewAuthority, issuePreviewCertificate } from './preview-ca.mjs'
import { directory } from './state.mjs'
import { standHostnames } from './hostnames.mjs'

const variables = {
  product: 'CADDY_WEB_DOMAIN',
  staff: 'PRODUCT_ADMIN_HOSTNAME',
  console: 'ADMIN_CONSOLE_HOSTNAME',
  api: 'CADDY_DOMAIN',
}

export function desktopTlsDirectory(stand) {
  return join(directory(stand.id), 'desktop-tls')
}

export async function prepareDesktopPreviewTls(stand) {
  const names = standHostnames({ uuid: stand.uuid, productAdminHost: stand.productAdminHost })
  const authority = await ensurePreviewAuthority()
  const folder = desktopTlsDirectory(stand)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const file = stand.productAdminHost ? 'Caddyfile.product-admin-stand' : 'Caddyfile.console-host'
  let caddyfile = await readFile(join(stand.snapshot, 'docker', 'caddy', file), 'utf8')
  for (const [surface, origin] of Object.entries(stand.origins)) {
    const site = `{$${variables[surface]}} {`
    if (!caddyfile.includes(site)) throw new Error(`Missing Caddy preview site for ${surface}`)
    const url = new URL(origin)
    if (url.protocol !== 'https:' || url.hostname !== names[surface])
      throw new Error(`Unexpected HTTPS preview origin for ${surface}`)
    const { cert, key } = await issuePreviewCertificate(authority, url.hostname)
    await writeFile(join(folder, `${surface}.crt`), cert, { mode: 0o600 })
    await writeFile(join(folder, `${surface}.key`), key, { mode: 0o600 })
    caddyfile = caddyfile.replace(
      site,
      `${site}\n  tls /run/amcore-preview-tls/${surface}.crt /run/amcore-preview-tls/${surface}.key`
    )
  }
  await writeFile(join(folder, 'Caddyfile'), caddyfile, { mode: 0o600 })
  stand.caFile = authority.root
}

export function isDesktopTlsMount(m, service, mount) {
  if (
    !m.desktopTls ||
    m.purpose !== 'preview' ||
    m.mobileNames ||
    m.topology !== 'host' ||
    service !== 'caddy' ||
    mount.read_only !== true
  )
    return false
  const folder = desktopTlsDirectory(m)
  return (
    (mount.target === '/etc/caddy/Caddyfile' && mount.source === join(folder, 'Caddyfile')) ||
    (mount.target === '/run/amcore-preview-tls' && mount.source === folder)
  )
}
