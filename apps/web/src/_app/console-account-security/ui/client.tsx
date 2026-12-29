'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'

import { AccountMfaController, AccountMfaJourney, browserMfaAdapter } from '@/features/account-mfa'
import { apiClient } from '@/shared/api/http-client'
import { ADMIN_CONSOLE_CONFIG } from '@/shared/lib/admin-console-topology'
import { getConsolePublicApiPath } from '@/shared/lib/console-public-api-path'
import { getConsoleOverviewHref, getConsoleSignInAgainHref } from '@/shared/lib/console-public-href'
import { useRouteProgressRouter } from '@/shared/lib/route-progress/use-route-progress-router'

export function ConsoleAccountSecurityClient() {
  const requestedFlow = useSearchParams().get('flow') ?? ''
  return <ConsoleAccountSecurityInstance key={requestedFlow} requestedFlow={requestedFlow} />
}

function ConsoleAccountSecurityInstance({ requestedFlow }: { requestedFlow: string }) {
  const router = useRouteProgressRouter()
  const queryClient = useQueryClient()
  const apiBase = getConsolePublicApiPath('/auth/mfa')
  const [controller] = useState(
    () =>
      new AccountMfaController({
        recoveryScope: `console:flow:${requestedFlow}`,
        ...browserMfaAdapter(apiBase, requestedFlow),
      })
  )
  useEffect(
    () =>
      controller.subscribe(() => {
        if (controller.getSnapshot().phase === 'changed') queryClient.clear()
      }),
    [controller, queryClient]
  )
  return (
    <AccountMfaJourney
      controller={controller}
      onComplete={() => {
        const view = controller.getSnapshot().view
        const target = view?.kind === 'flow' ? view.consoleReturn : undefined
        if (target) router.replace(target.href, { locale: target.locale })
        else router.replace(getConsoleOverviewHref())
      }}
      onExit={async () => {
        try {
          const host = ADMIN_CONSOLE_CONFIG.mode === 'host'
          const flowBinding = controller.getFlowBinding()
          if (flowBinding)
            await apiClient.post(apiBase, {
              action: 'cancel',
              operationId: crypto.randomUUID(),
              flowBinding,
            })
          else if (controller.getSessionIntent())
            await apiClient.post(
              host ? getConsolePublicApiPath('/auth/logout') : '/auth/logout',
              undefined,
              {
                headers: { 'x-amcore-context-session': controller.getSessionIntent() ?? '' },
              }
            )
          router.replace(`${getConsoleSignInAgainHref()}?entryId=${crypto.randomUUID()}`)
        } finally {
          queryClient.clear()
        }
      }}
    />
  )
}
