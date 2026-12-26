import { ContextRequestError } from '@/shared/api/bff/context-errors'
import { timeModeRoute } from '@/shared/api/bff/time-mode'
import { probeConsoleAccessWithToken } from '@/shared/api/console/access-probe'
import { establishmentConsoleDeps } from '@/shared/api/console/establishment-deps'
import { getConsoleOrigin } from '@/shared/lib/admin-console-config'
import { withConsoleHostGuard } from '@/shared/lib/console-host-guard'

function handle(request: Request) {
  const deps = establishmentConsoleDeps(request.headers)
  return timeModeRoute(
    request,
    {
      ...deps,
      async checkAccess(...args) {
        const result = await probeConsoleAccessWithToken(...args)
        if (result.kind === 'denied')
          throw new ContextRequestError(
            result.status,
            result.status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN'
          )
        if (result.kind !== 'admitted')
          throw new ContextRequestError(
            result.kind === 'upstream-unavailable' ? (result.status ?? 503) : 503,
            'SERVICE_UNAVAILABLE',
            result.kind === 'upstream-unavailable' ? result.retryAfterSeconds : undefined
          )
      },
    },
    deps.webContext?.origin ?? getConsoleOrigin() ?? ''
  )
}
export async function GET(request: Request) {
  return withConsoleHostGuard(request, () => handle(request))
}
export async function PATCH(request: Request) {
  return withConsoleHostGuard(request, () => handle(request))
}
