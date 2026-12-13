import { requireProductAdmin } from '@/_app/product-admin'
import { SessionsPage } from '@/_pages/settings'
import { sessionAdmission } from '@/shared/ui/session-admission.server'

export default async function Sessions() {
  const access = await sessionAdmission(requireProductAdmin({ page: 'sessions' }))
  if (!access.admitted) return access.fallback
  return <SessionsPage />
}
