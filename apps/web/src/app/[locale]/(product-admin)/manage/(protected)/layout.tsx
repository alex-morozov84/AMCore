import type { ReactNode } from 'react'
import { productAdminPath } from '@amcore/shared'

import { OrganizationAccessFrame } from '@/_app/organization-access'
import { ProductAdminHeader, ProductAdminSiteLink } from '@/_app/product-admin-header'
import { productAdminOrigins } from '@/shared/lib/product-admin-config.server'
import { SessionShell } from '@/shared/ui/session-admission.server'
import { SessionBanner } from '@/widgets/account-menu'

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <SessionShell admin>
      <OrganizationAccessFrame
        sessionsHref={productAdminPath('/settings/sessions')}
        sessionLoginHref={productAdminPath('/login')}
        headerEnd={<ProductAdminHeader />}
        sidebarFooter={<ProductAdminSiteLink siteOrigin={productAdminOrigins().site} />}
      >
        <SessionBanner />
        {children}
      </OrganizationAccessFrame>
    </SessionShell>
  )
}
