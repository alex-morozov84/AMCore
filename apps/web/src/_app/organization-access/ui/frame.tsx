import type { ReactNode } from 'react'
import { cookies } from 'next/headers'

import { PortalTime } from '@/features/time-mode'
import { ClientMessages } from '@/i18n/client-message-boundary'
import { SIDEBAR_COOKIE_NAME } from '@/shared/ui/sidebar-cookie'
import { AccountMenu } from '@/widgets/account-menu'
import { AppShell } from '@/widgets/app-shell'

import {
  organizationAccessHrefs,
  type OrganizationAccessPlacement,
  organizationAccessPlacement,
} from '../model/placement'

import { OrganizationNavigationEntry } from './navigation-entry'
import { PortalSessionBoundary } from './portal-session-boundary'

import 'server-only'

export async function OrganizationAccessFrame({
  children,
  placement = organizationAccessPlacement,
  headerEnd,
  sessionsHref,
  sidebarFooter,
  sessionLoginHref,
}: {
  children: ReactNode
  placement?: OrganizationAccessPlacement
  headerEnd?: ReactNode
  sessionsHref?: string
  sidebarFooter?: ReactNode
  sessionLoginHref?: string
}) {
  const value = (await cookies()).get(SIDEBAR_COOKIE_NAME)?.value
  const shell = (
    <AppShell
      homeHref={organizationAccessHrefs(placement).homeHref}
      headerEnd={headerEnd ?? <AccountMenu />}
      sessionsHref={sessionsHref}
      sidebarFooter={sidebarFooter}
      defaultSidebarOpen={value === undefined ? undefined : value === 'true'}
      navigationAfterDashboard={
        <OrganizationNavigationEntry
          staff={!!sessionLoginHref && placement === organizationAccessPlacement}
          placement={placement}
        />
      }
    >
      {children}
    </AppShell>
  )
  return (
    <ClientMessages
      namespaces={[
        'auth',
        'nav',
        'sessions',
        'account',
        'timeMode',
        'organizationAccess',
        'ownApiKeys',
        'dashboard',
      ]}
    >
      {!headerEnd || sessionLoginHref ? (
        <PortalSessionBoundary loginHref={sessionLoginHref}>
          <PortalTime>{shell}</PortalTime>
        </PortalSessionBoundary>
      ) : (
        shell
      )}
    </ClientMessages>
  )
}
