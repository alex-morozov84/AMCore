import { sql } from './ownership.mjs'
import { save } from './state.mjs'

export async function organizationFixture(m, api) {
  const account = m.accounts.find((a) => a.role === 'USER')
  if (!account) throw new Error('Organization profile requires preview USER')
  if (m.organization && m.organization.userId !== account.id) {
    m.legacyOrganizations = [...(m.legacyOrganizations ?? []), m.organization]
    delete m.organization
    await save(m)
  }
  if (m.organization) {
    const roles = await sql(
      m,
      `SELECT r.name FROM core.org_members om
      JOIN core.member_roles mr ON mr."memberId" = om.id
      JOIN core.roles r ON r.id = mr."roleId"
      WHERE om."userId" = :'user' AND om."organizationId" = :'organization';`,
      { user: account.id, organization: m.organization.id }
    )
    if (!roles.trim().split('\n').includes('ADMIN'))
      throw new Error('Preview organization membership changed; refusing silent reset')
    return
  }
  const login = await api.post('/api/v1/auth/login', {
    data: { email: account.email, password: account.password },
  })
  if (!login.ok()) throw new Error('Organization fixture login failed')
  const { accessToken } = await login.json()
  try {
    const response = await api.post('/api/v1/organizations', {
      headers: { authorization: `Bearer ${accessToken}` },
      data: { name: 'Preview organization', slug: `preview-${m.uuid}-demo` },
    })
    if (response.status() !== 201)
      throw new Error(`Organization fixture failed (${response.status()})`)
    const organization = await response.json()
    if (!organization.id) throw new Error('Organization fixture identity missing')
    m.organization = { id: organization.id, userId: account.id, role: 'ADMIN' }
    await save(m)
  } finally {
    // Drop the temporary API login; the reviewer receives a fresh BFF login.
    const logout = await api.post('/api/v1/auth/logout', {
      headers: { authorization: `Bearer ${accessToken}` },
    })
    requireLogout(logout)
  }
}

function requireLogout(response) {
  if (!response.ok()) throw new Error('Temporary organization login logout failed')
}

// Observe the selected page's own session-bound read, independent of list order and names.
export async function verifyPreviewOrganization(page, staff, id) {
  const segment = encodeURIComponent(id)
  const target = staff + '/organizations/' + segment
  const context = new URL('/api/product-access/organizations/' + segment + '/context', staff)
  const [response, document] = await Promise.all([
    page.waitForResponse((res) => res.url() === context.href && res.request().method() === 'GET'),
    page.goto(target),
  ])
  if (!document?.ok() || page.url() !== target || !response.ok())
    throw new Error('Preview organization access not proved')
  const binding = await response.request().headerValue('x-amcore-context-session')
  const body = await response.json()
  if (!binding || body.binding !== binding || body.data?.organization?.id !== id)
    throw new Error('Preview organization or session changed')
}
