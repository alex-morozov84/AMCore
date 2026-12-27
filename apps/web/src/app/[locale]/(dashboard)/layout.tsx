import type { ReactNode } from 'react'

import { OrganizationAccessFrame } from '@/_app/organization-access'
import { DashboardHeader } from '@/_app/site-account-menu'
import { SessionShell } from '@/shared/ui/session-admission.server'
import { SessionBanner } from '@/widgets/account-menu'

export const dynamic = 'force-dynamic'
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <SessionShell>
      <OrganizationAccessFrame headerEnd={<DashboardHeader />}>
        <SessionBanner />
        {children}
      </OrganizationAccessFrame>
    </SessionShell>
  )
}
