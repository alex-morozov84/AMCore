import type { ReactNode } from 'react'

import { OrganizationAccessFrame } from '@/_app/organization-access'
import { SessionShell } from '@/shared/ui/session-admission.server'
import { SessionBanner } from '@/widgets/account-menu'

export const dynamic = 'force-dynamic'
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <SessionShell>
      <OrganizationAccessFrame>
        <SessionBanner />
        {children}
      </OrganizationAccessFrame>
    </SessionShell>
  )
}
