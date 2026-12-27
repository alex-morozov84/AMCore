import 'server-only'

// Products must independently authorize their panel data against this session.
export function renderOrganizationPanel(_props: {
  organizationId: string
  expectedSession: string
}): React.ReactNode {
  return null
}
