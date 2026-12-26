import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

export function mobilePortalPaths(settings, site = 'product') {
  const locales = new Set(settings.locales.enabled.map((locale) => locale.toLowerCase()))
  const panels = new Set([
    'admin',
    'manage',
    settings['admin-console'].alias.toLowerCase(),
    settings['product-admin'].alias.toLowerCase(),
  ])
  const handlers = new Set(['console', 'product-admin', ...panels])

  return (target) => {
    const path = target.split('?', 1)[0]
    if (!path.startsWith('/') || path.includes('//') || /%2f|%5c|%25/i.test(path)) return false
    let segments
    try {
      segments = decodeURIComponent(path).toLowerCase().slice(1).split('/')
    } catch {
      return false
    }
    if (
      segments.some((segment) => segment === '.' || segment === '..' || /[\\;#?\s]/.test(segment))
    )
      return false
    if (locales.has(segments[0])) segments.shift()
    const [surface, handler] = segments
    const operations = settings['admin-console']
    const staff = settings['product-admin']
    const active = (panel, key) =>
      panel.mode === 'path' ? site === 'product' : panel.mode === 'host' && site === key
    if (surface === 'api' && handlers.has(handler))
      return (
        (handler === 'console' && active(operations, 'console')) ||
        (handler === 'product-admin' && active(staff, 'staff'))
      )
    if (panels.has(surface))
      return (
        site === 'product' &&
        [operations, staff].some(
          (panel) => panel.mode === 'path' && panel.alias.toLowerCase() === surface
        )
      )
    if (/^\/__nextjs_font\/geist(?:-mono)?-latin(?:-ext)?\.woff2$/.test(path)) return true
    if (surface?.startsWith('__next') || surface?.startsWith('__original-stack')) return false
    if (surface === '_next') return ['static', 'image', 'data'].includes(handler)
    return true
  }
}

// A new browser opening a protected Console link gets a 404 before it can
// sign in. Offer the existing login only for a document in an enabled section.
// Requests carrying a session (including a different role) keep the app verdict.
export async function consoleLoginForPreview(stand, site) {
  const panel = stand.exercisedSettings['admin-console']
  const host = panel.mode === 'host'
  if (panel.mode === 'disabled' || site !== (host ? 'console' : 'product')) return
  const root = join(stand.snapshot, 'apps/web/src/app/[locale]', panel.alias, '(protected)')
  const entries = await readdir(root, { withFileTypes: true })
  const sections = new Set(
    entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  )
  const locales = stand.exercisedSettings.locales.enabled
  const cookie = host ? '__Host-amcore_console_session=' : 'amcore_session='
  return ({ method, headers, url }) => {
    if (
      method !== 'GET' ||
      headers['sec-fetch-dest'] !== 'document' ||
      headers.rsc ||
      headers.cookie?.split(';').some((value) => value.trim().startsWith(cookie))
    )
      return
    const parts = url.split('?', 1)[0].slice(1).split('/')
    let prefix = ''
    if (locales.length > 1) {
      if (!locales.includes(parts[0])) return
      prefix = '/' + parts.shift()
    }
    if (!host && parts.shift() !== panel.alias) return
    if (parts[0] && !sections.has(parts[0])) return
    return prefix + '/login'
  }
}
