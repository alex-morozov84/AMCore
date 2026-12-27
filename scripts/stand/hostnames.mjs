import { createHash } from 'node:crypto'

export function panelHostnameLabel(alias) {
  if (typeof alias !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(alias))
    throw new Error('Invalid panel alias for managed hostname')
  return alias.replaceAll('_', '-').replace(/-+$/, '')
}

export function standHostnames({
  uuid,
  worktree,
  id,
  productAdminHost,
  mobileNames,
  panelAliases,
  consoleEnabled,
  consoleTopology,
}) {
  const staff = panelAliases ? panelHostnameLabel(panelAliases.staff) : 'staff'
  const consoleHost = consoleEnabled && consoleTopology === 'host'
  const consoleLabel =
    panelAliases && consoleHost ? panelHostnameLabel(panelAliases.console) : 'console'
  const suffix = mobileNames
    ? createHash('sha256')
        .update(JSON.stringify([worktree, id]))
        .digest('hex')
        .slice(0, 16)
    : uuid.replaceAll('-', '').slice(0, 12)
  const domain = mobileNames ? 'local' : 'localhost'
  const product = `app-${suffix}.${domain}`
  // Legacy mobileNames=true records keep their nested names. New .local web
  // names have one label so resolvers do not also query unicast DNS for them.
  const panelName = (label) =>
    productAdminHost && mobileNames !== 'flat'
      ? `${label}.${product}`
      : `${label}-${suffix}.${domain}`
  const names = {
    product,
    console: panelName(consoleLabel),
    api: panelName('api'),
    ...(productAdminHost && { staff: panelName(staff) }),
  }
  const panels = [...(productAdminHost ? ['staff'] : []), ...(consoleHost ? ['console'] : [])]
  for (const panel of panels) {
    const hostname = names[panel]
    // The aliases are ASCII. Reserve the IDNA prefix regardless of the URL parser's version.
    if (
      panelAliases &&
      (hostname.startsWith('xn--') || URL.parse(`https://${hostname}/`)?.hostname !== hostname)
    )
      throw new Error(
        `Panel alias "${panelAliases[panel]}" gives an invalid HTTPS address: ${hostname}`
      )
  }
  const active = [names.product, names.api, ...panels.map((panel) => names[panel])]
  if (panelAliases && new Set(active).size !== active.length)
    throw new Error(
      `Conflicting managed hostname for panel aliases "${panelAliases.staff}" and "${panelAliases.console}" (portal and API names are reserved)`
    )
  return names
}
