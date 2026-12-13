import { OrganizationInvitationsMount } from '@/_app/organization-access/index.server'
import { ProductAdminRecovery, requireProductAdmin } from '@/_app/product-admin'
import { sessionAdmission } from '@/shared/ui/session-admission.server'

export const dynamic = 'force-dynamic'
export default async function Invitations({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const access = await sessionAdmission(
    requireProductAdmin({ page: 'invites', orgId: id }, await searchParams)
  )
  if (!access.admitted) return access.fallback
  return (
    <OrganizationInvitationsMount
      deniedContent={<ProductAdminRecovery />}
      id={id}
      searchParams={searchParams}
    />
  )
}
