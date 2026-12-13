import { requireProductAdmin } from '@/_app/product-admin'
import { DashboardPage } from '@/_pages/dashboard'
import { sessionAdmission } from '@/shared/ui/session-admission.server'

export default async function Dashboard() {
  const access = await sessionAdmission(requireProductAdmin({ page: 'organizations' }))
  if (!access.admitted) return access.fallback
  const { user } = access.session
  return <DashboardPage userName={user.name} />
}
