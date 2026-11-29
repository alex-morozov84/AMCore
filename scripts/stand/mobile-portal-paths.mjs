export function mobilePortalPaths(settings) {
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
    return !panels.has(surface) && !(surface === 'api' && handlers.has(handler))
  }
}
