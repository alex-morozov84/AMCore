import { OrganizationRoleMount } from '@/_app/organization-access/index.server'
import { ProductAdminRecovery, requireProductAdmin } from '@/_app/product-admin'
import { sessionAdmission } from '@/shared/ui/session-admission.server'

export const dynamic = 'force-dynamic'
export default async function Role({
  params,
}: {
  params: Promise<{ id: string; roleId: string }>
}) {
  const { id, roleId } = await params
  const access = await sessionAdmission(requireProductAdmin({ page: 'role', orgId: id, roleId }))
  if (!access.admitted) return access.fallback
  return <OrganizationRoleMount deniedContent={<ProductAdminRecovery />} id={id} roleId={roleId} />
}
