import { headers } from 'next/headers'
import { productAdminPath } from '@amcore/shared'

import { AccountSecurityPage } from '@/_pages/account-security'
import { ClientMessages } from '@/i18n/client-message-boundary'
import { getOptionalSession, redirectToLogin, requireSession } from '@/shared/api/bff/dal'
import { resolveProductWebContext } from '@/shared/api/bff/product-web-context.server'
import { sessionAdmission } from '@/shared/ui/session-admission.server'

import { AccountSecurityClient } from '../ui/client'

import 'server-only'

export async function AccountSecurityMount({
  frontend = 'site',
  pending = false,
}: {
  frontend?: 'site' | 'admin'
  pending?: boolean
}) {
  const context = resolveProductWebContext(
    await headers(),
    frontend === 'site' ? 'site-auth' : 'admin-auth'
  )
  if (!pending) {
    const access = await sessionAdmission(
      frontend === 'site' ? requireSession() : getOptionalSession('admin-auth')
    )
    if (!access.admitted) return access.fallback
    if (!access.session) await redirectToLogin(context.loginPath)
  }
  return (
    <ClientMessages namespaces={['accountMfa']}>
      <AccountSecurityPage>
        <AccountSecurityClient
          key={`${context.audience}:${frontend}`}
          placement={{
            apiBase: frontend === 'site' ? '/auth/mfa' : '/product-admin/auth/mfa',
            logoutPath: frontend === 'site' ? '/auth/logout' : '/product-admin/auth/logout',
            passwordRecoveryHref:
              frontend === 'site' ? '/forgot-password' : productAdminPath('/forgot-password'),
            loginHref: context.loginPath,
            completeHref: frontend === 'site' ? '/' : productAdminPath('/organizations'),
          }}
        />
      </AccountSecurityPage>
    </ClientMessages>
  )
}
