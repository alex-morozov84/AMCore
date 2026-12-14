import { headers } from 'next/headers'
import { setRequestLocale } from 'next-intl/server'

import { RegisterPage } from '@/_pages/auth'
import { ClientMessages } from '@/i18n/client-message-boundary'
import { resolveLocaleParam } from '@/i18n/params'
import { redirectIfAuthenticated } from '@/shared/api/bff/dal'
import { getOAuthProviders } from '@/shared/api/bff/oauth-providers'
import { passkeysConfigured, readPasskeyCapabilities } from '@/shared/api/bff/passkey-handler'
import { resolveProductWebContext } from '@/shared/api/bff/product-web-context.server'
import { getPublicSignupPolicy } from '@/shared/api/bff/signup-policy'

// `redirectIfAuthenticated()` reads `cookies()` — see the identical export
// on `(dashboard)/page.tsx` for why this avoids build-time noise.
export const dynamic = 'force-dynamic'

export default async function Register({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocaleParam(params)
  setRequestLocale(locale)
  await redirectIfAuthenticated(locale)

  const source = passkeysConfigured() ? await headers() : null
  const [oauthProviders, publicSignupEnabled, passkeys] = await Promise.all([
    getOAuthProviders(),
    getPublicSignupPolicy(),
    source ? readPasskeyCapabilities(source, resolveProductWebContext(source, 'site-auth')) : null,
  ])

  const page = (
    <RegisterPage
      oauthProviders={oauthProviders}
      publicSignupEnabled={publicSignupEnabled}
      passkeySignup={passkeys?.registrationMode === 'passkey'}
    />
  )
  return passkeys?.registrationMode === 'passkey' ? (
    <ClientMessages namespaces={['passkeys']}>{page}</ClientMessages>
  ) : (
    page
  )
}
