import { cookies, headers } from 'next/headers'
import { productAdminPath } from '@amcore/shared'

import { AccountSecurityPage } from '@/_pages/account-security'
import { PasskeySettings } from '@/features/passkey-settings'
import { ClientMessages } from '@/i18n/client-message-boundary'
import { contextSessionBinding } from '@/shared/api/bff/context-session'
import {
  getOptionalSession,
  getOptionalSessionEntry,
  redirectToLogin,
  requireSession,
} from '@/shared/api/bff/dal'
import { passkeysConfigured } from '@/shared/api/bff/passkey-handler'
import { resolveProductWebContext } from '@/shared/api/bff/product-web-context.server'
import type { QueryOwner } from '@/shared/api/query-session'
import { sessionAdmission } from '@/shared/ui/session-admission.server'

import { AccountSecurityClient } from '../ui/client'

import { PersonalLogoutMessages } from './personal-logout-messages'

import 'server-only'

export async function AccountSecurityMount({
  frontend = 'site',
  pending = false,
  openPasskeySetup = false,
}: {
  frontend?: 'site' | 'admin'
  pending?: boolean
  openPasskeySetup?: boolean
}) {
  const context = resolveProductWebContext(
    await headers(),
    frontend === 'site' ? 'site-auth' : 'admin-auth'
  )
  let passkeyOwner: QueryOwner | null = null
  if (!pending) {
    const access = await sessionAdmission(
      frontend === 'site' ? requireSession() : getOptionalSession('admin-auth')
    )
    if (!access.admitted) return access.fallback
    if (!access.session) await redirectToLogin(context.loginPath)
    if (passkeysConfigured()) {
      const entry = await getOptionalSessionEntry(
        frontend === 'site' ? 'product-data' : 'admin-auth'
      )
      const cookie = (await cookies()).get(context.cookieName)?.value
      if (entry && cookie && entry.userSnapshot)
        passkeyOwner = {
          userId: entry.userSnapshot.id,
          contextSession: contextSessionBinding(cookie, entry),
        }
    }
  }
  const personal = frontend === 'site' && !pending
  const page = (
    <ClientMessages namespaces={['accountMfa']}>
      <AccountSecurityPage>
        <AccountSecurityClient
          personal={personal}
          key={`${context.audience}:${frontend}`}
          settingsPage={
            passkeyOwner
              ? {
                  contextSession: passkeyOwner.contextSession,
                  content: (
                    <ClientMessages namespaces={['passkeys']}>
                      <PasskeySettings
                        key={passkeyOwner.contextSession}
                        base={frontend === 'site' ? '/auth' : '/product-admin/auth'}
                        owner={passkeyOwner}
                        loginHref={context.loginPath}
                        openSetup={openPasskeySetup}
                        verifyHref={
                          frontend === 'site'
                            ? '/resend-verification'
                            : productAdminPath('/resend-verification')
                        }
                        recoveryHref={`${frontend === 'site' ? '/forgot-password' : productAdminPath('/forgot-password')}?recovery=access`}
                      />
                    </ClientMessages>
                  ),
                }
              : undefined
          }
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
  return personal ? <PersonalLogoutMessages>{page}</PersonalLogoutMessages> : page
}
