import { authFailureResponse } from '@/shared/api/bff/auth-failure-response'
import { handlePasskey } from '@/shared/api/bff/passkey-handler'
import { resolveProductWebContext } from '@/shared/api/bff/product-web-context.server'
import { consoleBrowserContext } from '@/shared/api/console/browser-context'
import { ADMIN_CONSOLE_CONFIG } from '@/shared/lib/admin-console-topology'
import { withConsoleHostGuard } from '@/shared/lib/console-host-guard'

export function POST(request: Request) {
  return withConsoleHostGuard(request, async () => {
    try {
      return await handlePasskey(
        request,
        ADMIN_CONSOLE_CONFIG.mode === 'host'
          ? consoleBrowserContext(request)
          : resolveProductWebContext(request.headers, 'site-auth'),
        true
      )
    } catch (error) {
      return authFailureResponse(request, error)
    }
  })
}
