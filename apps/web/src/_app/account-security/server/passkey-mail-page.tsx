import { cookies, headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { frontendAuthPath, productAdminPath } from '@amcore/shared'

import { PasskeyMailCompletion } from '@/features/passkey-mail'
import { ClientMessages } from '@/i18n/client-message-boundary'
import { contextSessionBinding } from '@/shared/api/bff/context-session'
import { getOptionalSessionEntry } from '@/shared/api/bff/dal'
import { readPasskeyCapabilities } from '@/shared/api/bff/passkey-handler'
import { resolveProductWebContext } from '@/shared/api/bff/product-web-context.server'

import 'server-only'

export async function PasskeyMailPage({
  token,
  purpose,
  frontend = 'site',
}: {
  token?: string
  purpose: 'signup' | 'loss' | 'firstPassword'
  frontend?: 'site' | 'admin'
}) {
  const request = await headers()
  const context = resolveProductWebContext(
    request,
    frontend === 'site' ? 'site-auth' : 'admin-auth'
  )
  const capability = await readPasskeyCapabilities(request, context)
  const entry =
    purpose === 'firstPassword'
      ? await getOptionalSessionEntry(frontend === 'site' ? 'product-data' : 'admin-auth')
      : null
  const passwordRequirements =
    purpose === 'signup' ? undefined : (await getTranslations('auth'))('passwordRequirements')
  const cookie = entry ? (await cookies()).get(context.cookieName)?.value : null
  return (
    <ClientMessages namespaces={['passkeys']}>
      <PasskeyMailCompletion
        token={token}
        base={frontend === 'site' ? '/auth' : '/product-admin/auth'}
        loginHref={context.loginPath}
        restartHref={
          purpose === 'firstPassword'
            ? frontend === 'site'
              ? '/account/security'
              : productAdminPath('/account/security')
            : purpose === 'signup'
              ? '/register'
              : `${frontendAuthPath(frontend, '/forgot-password')}?recovery=access`
        }
        purpose={purpose}
        passwordRequirements={passwordRequirements}
        enabled={capability.enabled}
        contextSession={entry && cookie ? contextSessionBinding(cookie, entry) : undefined}
      />
    </ClientMessages>
  )
}
