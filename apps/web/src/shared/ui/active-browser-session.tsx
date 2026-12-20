'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { productAdminPath } from '@amcore/shared'
import { useQueryClient } from '@tanstack/react-query'

import {
  ActiveBrowserSessionError,
  BrowserPreparationChangedError,
  PendingBrowserFlowError,
} from '@/shared/api/auth-api'
import { apiClient } from '@/shared/api/http-client'
import { markPortalSessionChanged } from '@/shared/api/portal-session-marker'
import { markProductAdminSessionChanged } from '@/shared/api/session-change'

import { ApiErrorAlert } from './api-error-alert'
import { Button } from './button'
import { RouteProgressLink } from './route-progress-link'

export function ActiveBrowserSession({ session }: { session: ActiveBrowserSessionError }) {
  const t = useTranslations('auth')
  const client = useQueryClient()
  const [status, setStatus] = useState<'ready' | 'pending' | 'signed-out'>('ready')
  const [error, setError] = useState<unknown>()
  const signedOut = status === 'signed-out'
  const message = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    message.current?.focus()
  }, [session, signedOut])
  const administration = session.base === '/product-admin/auth'

  async function signOut() {
    setStatus('pending')
    setError(undefined)
    try {
      await apiClient.post(`${session.base}/logout`, undefined, {
        headers: { 'x-amcore-context-session': session.contextSession },
      })
      client.clear()
      if (administration) markProductAdminSessionChanged()
      else markPortalSessionChanged()
      setStatus('signed-out')
    } catch (failure) {
      setError(failure)
      setStatus('ready')
    }
  }

  return (
    <div className="space-y-2">
      <p ref={message} role="status" tabIndex={-1}>
        {t(status === 'signed-out' ? 'activeSessionSignedOut' : 'activeSessionHelp')}
      </p>
      {status !== 'signed-out' && (
        <>
          <ApiErrorAlert error={error} />
          <div className="flex flex-wrap items-center gap-3">
            <RouteProgressLink href={administration ? productAdminPath('/') : '/'}>
              {t('activeSessionContinue')}
            </RouteProgressLink>
            <Button
              type="button"
              variant="outline"
              disabled={status === 'pending'}
              onClick={signOut}
            >
              {t('activeSessionSignOut')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

export function BrowserPreparationNotice({
  error,
  mfaHref = '/mfa',
  registration = false,
}: {
  error: unknown
  mfaHref?: string
  registration?: boolean
}) {
  const t = useTranslations('auth')
  if (error instanceof ActiveBrowserSessionError)
    return <ActiveBrowserSession key={error.contextSession} session={error} />
  if (error instanceof PendingBrowserFlowError)
    return (
      <RouteProgressLink href={`${mfaHref}?flow=${encodeURIComponent(error.flowBinding)}`}>
        {t('existingSignInAction')}
      </RouteProgressLink>
    )
  if (error instanceof BrowserPreparationChangedError)
    return <p role="alert">{t(registration ? 'retryRegistrationForm' : 'retrySignInForm')}</p>
  return <ApiErrorAlert error={error} />
}
