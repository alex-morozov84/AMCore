import { standHostnames } from './hostnames.mjs'

export function previewAddresses(m) {
  const panel = (key, host) => {
    const alias = m.exercisedSettings[key].alias
    return host ? host + m.localePrefix : product + '/' + alias
  }
  const product = m.origins.product + m.localePrefix
  return {
    product,
    staff: panel('product-admin', m.productAdminHost && m.origins.staff),
    ...(m.consoleEnabled && {
      console: panel('admin-console', m.consoleTopology === 'host' && m.origins.console),
    }),
  }
}

export function previewSites(m) {
  const keys = ['product']
  if (m.productAdminHost) keys.push('staff')
  if (m.consoleEnabled && m.consoleTopology === 'host') keys.push('console')
  return keys
}

export function previewOrigins(m) {
  const names = standHostnames(m)
  const origins = previewSites(m).map((key) => {
    const url = new URL(m.origins[key])
    if (url.href !== `https://${names[key]}:${m.ports.tls}/`)
      throw new Error('Invalid preview origin')
    return url
  })
  return origins
}

export function printPreviewAddresses(m) {
  const urls = previewAddresses(m)
  console.log(`Portal: ${urls.product}\nProduct administration: ${urls.staff}/organizations`)
  if (urls.console)
    console.log(`Operations Console: ${urls.console}/users\nMFA: pnpm stand code --id ${m.id}`)
}
