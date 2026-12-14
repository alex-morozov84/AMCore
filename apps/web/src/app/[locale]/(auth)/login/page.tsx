import { headers } from 'next/headers'
import { setRequestLocale } from 'next-intl/server'

import { LoginPage } from '@/_pages/auth'
import { resolveLocaleParam } from '@/i18n/params'
import { redirectIfAuthenticated } from '@/shared/api/bff/dal'
import { getOAuthProviders } from '@/shared/api/bff/oauth-providers'
import { passkeysConfigured, readPasskeyCapabilities } from '@/shared/api/bff/passkey-handler'
import { resolveProductWebContext } from '@/shared/api/bff/product-web-context.server'
import { getPublicSignupPolicy } from '@/shared/api/bff/signup-policy'

// `redirectIfAuthenticated()` reads `cookies()` — see the identical export
// on `(dashboard)/page.tsx` for why this avoids build-time noise.
export const dynamic = 'force-dynamic'

export default async function Login({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ oauthError?: string | string[]; passwordChanged?: string | string[] }>
}) {
  const locale = await resolveLocaleParam(params)
  setRequestLocale(locale)
  await redirectIfAuthenticated(locale)

  const passkeyRecovery = passkeysConfigured()
  const request = passkeyRecovery ? await headers() : null
  const [oauthProviders, { oauthError, passwordChanged }, publicSignupEnabled, passkeys] =
    await Promise.all([
      getOAuthProviders(),
      searchParams,
      getPublicSignupPolicy(),
      request
        ? readPasskeyCapabilities(request, resolveProductWebContext(request, 'site-auth'))
        : null,
    ])

  return (
    <LoginPage
      oauthProviders={oauthProviders}
      oauthError={oauthError}
      passwordChanged={passwordChanged === '1'}
      publicSignupEnabled={publicSignupEnabled}
      passkeys={passkeys?.enabled}
      passkeyRecovery={passkeyRecovery}
    />
  )
}
