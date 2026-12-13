import { SessionsPage } from '@/_pages/settings'
import { requireSession } from '@/shared/api/bff/dal'
import { sessionAdmission } from '@/shared/ui/session-admission.server'

// `requireSession()` reads `cookies()` — see the identical export on
// `(dashboard)/page.tsx` for why this avoids build-time noise.
export const dynamic = 'force-dynamic'

export default async function Sessions() {
  const access = await sessionAdmission(requireSession())
  if (!access.admitted) return access.fallback

  return <SessionsPage />
}
