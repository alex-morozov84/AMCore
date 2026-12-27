'use client'

import { type ReactNode, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import {
  frontendAuthPath,
  type MfaBrowserResult,
  type MfaBrowserView,
  productAdminReturnPath,
} from '@amcore/shared'
import { useQueryClient } from '@tanstack/react-query'

import { AccountMfaController, AccountMfaJourney } from '@/features/account-mfa'
import { captureLogoutSession, useRequestedLogout } from '@/features/auth-logout'
import { apiClient } from '@/shared/api/http-client'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'
import { Button } from '@/shared/ui/button'

import { usePersonalLogout } from './personal-logout'

export interface AccountSecurityPlacement {
  apiBase: '/auth/mfa' | '/product-admin/auth/mfa'
  logoutPath: '/auth/logout' | '/product-admin/auth/logout'
  passwordRecoveryHref: string
  loginHref: string
  completeHref: string
}

interface AccountSecurityProps {
  placement: AccountSecurityPlacement
  settingsPage?: { content: ReactNode; contextSession: string }
}

type InstanceProps = AccountSecurityProps & { requestedFlow: string }

export function AccountSecurityClient({
  personal,
  ...props
}: AccountSecurityProps & { personal?: boolean }) {
  const requestedFlow = useSearchParams().get('flow') ?? ''
  const Instance = personal ? PersonalSecurity : AccountSecurityInstance
  return (
    <Instance
      key={`${props.placement.apiBase}:${requestedFlow}`}
      {...props}
      requestedFlow={requestedFlow}
    />
  )
}

function PersonalSecurity(props: InstanceProps) {
  const { request, blocked, feedback } = usePersonalLogout()
  const requestLogout = useRequestedLogout(request)
  return (
    <>
      <AccountSecurityInstance {...props} requestLogout={requestLogout} blocked={blocked} />
      {feedback}
    </>
  )
}

function AccountSecurityInstance({
  placement,
  settingsPage,
  requestedFlow,
  requestLogout,
  blocked,
}: InstanceProps & { requestLogout?: ReturnType<typeof useRequestedLogout>; blocked?: boolean }) {
  const t = useTranslations('accountMfa')
  const [replaced, setReplaced] = useState(false)
  const router = useRouteProgressRouter()
  const queryClient = useQueryClient()
  const [controller] = useState(
    () =>
      new AccountMfaController({
        recoveryScope: `${placement.apiBase}:flow:${requestedFlow}`,
        inspect: (operationId, flowBinding) =>
          apiClient.get<MfaBrowserView>(
            `${placement.apiBase}${operationId ? `?operationId=${encodeURIComponent(operationId)}` : ''}`,
            {
              headers: {
                'x-amcore-mfa-flow': flowBinding ?? requestedFlow,
              },
            }
          ),
        command: (command) => apiClient.post<MfaBrowserResult>(placement.apiBase, command),
        resolveStart: (operationId, purpose) =>
          apiClient.post<MfaBrowserResult>(`${placement.apiBase}/settings-start/status`, {
            action: 'status',
            operationId,
            purpose,
          }),
      })
  )
  useEffect(
    () =>
      controller.subscribe(() => {
        if (controller.getSnapshot().phase === 'changed') queryClient.clear()
      }),
    [controller, queryClient]
  )
  if (replaced)
    return <Button onClick={() => window.location.reload()}>{t('reloadSettings')}</Button>
  const intent = () => controller.getSessionIntent() ?? settingsPage?.contextSession
  const voluntary = () => {
    const { phase } = controller.getSnapshot()
    return phase !== 'changed' && phase !== 'submitting' && !controller.getFlowBinding()
  }
  return (
    <AccountMfaJourney
      requestExit={
        requestLogout &&
        ((exit) => {
          if (controller.getSnapshot().phase === 'submitting') return
          const expected = intent()
          if (!expected || !voluntary()) return exit()
          if (blocked) return
          return requestLogout(exit, expected, () => voluntary() && intent() === expected)
        })
      }
      controller={controller}
      settingsContent={settingsPage?.content}
      passwordRecoveryHref={placement.passwordRecoveryHref}
      onExit={async () => {
        const flowBinding = controller.getFlowBinding()
        const expected = flowBinding ? undefined : intent()
        const current = expected && captureLogoutSession(queryClient, expected)
        const concealed = controller.getSnapshot()
        const recover = () => {
          if (controller.getSnapshot() === concealed) setReplaced(true)
        }
        if (current && !current()) return recover()
        try {
          if (flowBinding)
            await apiClient.post(placement.apiBase, {
              action: 'cancel',
              operationId: crypto.randomUUID(),
              flowBinding,
            })
          else if (expected)
            await apiClient.post(placement.logoutPath, undefined, {
              headers: { 'x-amcore-context-session': expected },
            })
        } catch (error) {
          if (current && !current()) return recover()
          queryClient.clear()
          throw error
        }
        if (current && !current()) return recover()
        const restart = placement.loginHref.replace(/\/login$/, '/sign-in-again')
        router.replace(`${restart}?entryId=${crypto.randomUUID()}`)
        queryClient.clear()
      }}
      onComplete={() => {
        const view = controller.getSnapshot().view
        if (view?.kind === 'flow' && view.purpose === 'rotate_codes') {
          void controller.resetToSettings()
          return
        }
        if (view?.kind === 'flow' && view.invitationFlowId) {
          router.replace(
            frontendAuthPath(
              placement.apiBase === '/auth/mfa' ? 'site' : 'admin',
              `/invite/flow/${view.invitationFlowId}`
            )
          )
        } else if (view?.kind === 'flow' && view.consoleReturn) {
          router.replace(view.consoleReturn.href, { locale: view.consoleReturn.locale })
        } else if (view?.kind === 'flow' && view.returnTo) {
          router.replace(productAdminReturnPath(view.returnTo), { locale: view.returnTo.locale })
        } else router.replace(placement.completeHref)
      }}
    />
  )
}
