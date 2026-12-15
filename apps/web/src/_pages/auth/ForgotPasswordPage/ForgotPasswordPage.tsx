import { useTranslations } from 'next-intl'

import { ForgotPasswordForm } from '@/features/auth-forgot-password'
import type { AuthActionBase } from '@/shared/api/auth-api'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'

export function ForgotPasswordPage({
  actionBase,
  loginHref = '/login',
  accessRecovery = false,
}: { actionBase?: AuthActionBase; loginHref?: string; accessRecovery?: boolean } = {}) {
  const t = useTranslations('auth')

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="text-center">
        <CardTitle as="h1" className="text-2xl">
          {t(accessRecovery ? 'accessRecoveryTitle' : 'forgotPasswordTitle')}
        </CardTitle>
        <CardDescription>
          {t(accessRecovery ? 'accessRecoveryDescription' : 'forgotPasswordSubtitle')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ForgotPasswordForm actionBase={actionBase} accessRecovery={accessRecovery} />
        <p className="mt-4 text-center text-sm text-muted-foreground">
          {/* `underline`, not `hover:underline` — see LoginPage/RegisterPage's
          identical link-in-text-block reasoning. */}
          <RouteProgressLink href={loginHref} className="text-primary underline">
            {t('backToLogin')}
          </RouteProgressLink>
        </p>
      </CardContent>
    </Card>
  )
}
