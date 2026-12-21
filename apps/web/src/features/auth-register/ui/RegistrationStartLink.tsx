'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'

import { startBrowserSignIn } from '@/shared/api/auth-api'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'
import { BrowserPreparationNotice } from '@/shared/ui/active-browser-session'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'

export function RegistrationStartLink() {
  const t = useTranslations('auth')
  const router = useRouteProgressRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  return (
    <div className="mt-4 text-center text-sm text-muted-foreground">
      {t('noAccount')}{' '}
      <RouteProgressLink
        href="/register"
        className="text-primary underline"
        aria-disabled={busy}
        onNavigate={(event) => {
          event.preventDefault()
          if (busy) return
          setBusy(true)
          setError(undefined)
          void startBrowserSignIn('/auth', { intent: 'register' })
            .then(() => router.push('/register'))
            .catch(setError)
            .finally(() => setBusy(false))
        }}
      >
        {t('register')}
      </RouteProgressLink>
      <BrowserPreparationNotice error={error} registration />
    </div>
  )
}
