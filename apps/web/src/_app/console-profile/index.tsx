import { cookies } from 'next/headers'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { ConsolePageFrame } from '@/_pages/console'
import { PasskeySettings } from '@/features/passkey-settings'
import { ClientMessages } from '@/i18n/client-message-boundary'
import { contextSessionBinding } from '@/shared/api/bff/context-session'
import { getOptionalSessionEntry } from '@/shared/api/bff/dal'
import { passkeysConfigured } from '@/shared/api/bff/passkey-handler'
import { getConsoleLogoutIntent } from '@/shared/api/console/access-token'
import { getConsoleSessionEntry } from '@/shared/api/console/session'
import { CONSOLE_SESSION_COOKIE_NAME } from '@/shared/api/console/session-cookie'
import { ADMIN_CONSOLE_CONFIG } from '@/shared/lib/admin-console-topology'
import { hasCanonicalConsoleHost } from '@/shared/lib/console-host-guard'
import { requireSuperAdmin } from '@/shared/lib/require-super-admin'
import { PrimaryUnavailableFallback } from '@/shared/ui/primary-unavailable-fallback'

import { ConsoleProfileClient } from './ui/profile-client'

import 'server-only'

export async function ConsoleProfileMount() {
  if (!(await hasCanonicalConsoleHost())) notFound()
  if ((await requireSuperAdmin()) === 'unavailable')
    return <PrimaryUnavailableFallback reason="upstream" />
  const scope = await getConsoleLogoutIntent()
  if (!scope) return <PrimaryUnavailableFallback reason="upstream" />
  const t = await getTranslations('console')
  const host = ADMIN_CONSOLE_CONFIG.mode === 'host'
  const entry = passkeysConfigured()
    ? await (host ? getConsoleSessionEntry() : getOptionalSessionEntry('site-auth'))
    : null
  const cookie = entry
    ? (await cookies()).get(host ? CONSOLE_SESSION_COOKIE_NAME : 'amcore_session')?.value
    : null
  const session = entry && cookie ? contextSessionBinding(cookie, entry) : null
  return (
    <ConsolePageFrame fallback={null}>
      <div className="space-y-8">
        <h1 className="text-2xl font-semibold">{t('profileSettings')}</h1>
        {session && entry?.userSnapshot && (
          <ClientMessages namespaces={['accountMfa', 'passkeys']}>
            <PasskeySettings
              key={session}
              base={host ? '/auth' : '/console/auth'}
              owner={{ userId: entry.userSnapshot.id, contextSession: session }}
              loginHref="/login"
            />
          </ClientMessages>
        )}
        <ConsoleProfileClient key={scope} scope={scope} />
      </div>
    </ConsolePageFrame>
  )
}
