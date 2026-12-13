import { OrganizationAccessMount } from '@/_app/organization-access/index.server'
import { ProductAdminRecovery, requireProductAdmin } from '@/_app/product-admin'
import { sessionAdmission } from '@/shared/ui/session-admission.server'

export const dynamic = 'force-dynamic'
export default async function Organizations({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const access = await sessionAdmission(
    requireProductAdmin({ page: 'organizations' }, await searchParams)
  )
  if (!access.admitted) return access.fallback
  return (
    <OrganizationAccessMount deniedContent={<ProductAdminRecovery />} searchParams={searchParams} />
  )
}
