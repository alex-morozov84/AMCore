import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { LoginForm } from '@/features/auth-login'
import { OAuthErrorAlert, OAuthSection } from '@/features/auth-oauth'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'

interface LoginPageProps {
  oauthProviders: string[]
  /** The raw `?oauthError=` query value — see `OAuthErrorAlert` for normalization/allowlisting. */
  oauthError?: string | string[]
  passwordChanged?: boolean
  publicSignupEnabled?: boolean | null
  loginForm?: ReactNode
  passkeys?: boolean
  passkeyRecovery?: boolean
  oauthLinks?: Partial<Record<'google' | 'github' | 'apple', string>>
  title?: ReactNode
}

export function LoginPage({
  oauthProviders,
  oauthError,
  passwordChanged,
  publicSignupEnabled = true,
  loginForm,
  passkeys,
  passkeyRecovery,
  oauthLinks,
  title,
}: LoginPageProps) {
  const t = useTranslations('auth')

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="text-center">
        <CardTitle as="h1" className="text-2xl">
          {title ?? t('login')}
        </CardTitle>
        <CardDescription>{t('loginSubtitle')}</CardDescription>
      </CardHeader>
      <CardContent>
        {passwordChanged && (
          <p role="status" className="mb-4 text-sm">
            {t('passwordChangedSignIn')}
          </p>
        )}
        <OAuthErrorAlert code={oauthError} className="mb-4" />
        <OAuthSection providers={oauthProviders} links={oauthLinks} />
        {loginForm ?? (
          <LoginForm
            passkeyBase={passkeys ? '/auth' : undefined}
            passkeyRecovery={passkeyRecovery}
          />
        )}
        {publicSignupEnabled === true && (
          <p className="mt-4 text-center text-sm text-muted-foreground">
            {t('noAccount')}{' '}
            {/* `underline`, not `hover:underline`: a link inside body text needs
          a non-color way to be told apart from plain text at rest, not only
          on hover/focus (axe `link-in-text-block`) — this text/link pair is
          also below the 3:1 contrast ratio the color-only cue would need. */}
            <RouteProgressLink href="/register" className="text-primary underline">
              {t('register')}
            </RouteProgressLink>
          </p>
        )}
      </CardContent>
    </Card>
  )
}
