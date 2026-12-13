import { OrganizationMembersMount } from '@/_app/organization-access/index.server'
import { ProductAdminRecovery, requireProductAdmin } from '@/_app/product-admin'
import { sessionAdmission } from '@/shared/ui/session-admission.server'

export const dynamic = 'force-dynamic'
export default async function Members({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const access = await sessionAdmission(
    requireProductAdmin({ page: 'members', orgId: id }, await searchParams)
  )
  if (!access.admitted) return access.fallback
  return (
    <OrganizationMembersMount
      deniedContent={<ProductAdminRecovery />}
      id={id}
      searchParams={searchParams}
    />
  )
}
