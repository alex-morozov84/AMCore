import { AuthErrorCode, publicationStatusSchema } from '@amcore/shared'

import type { BrowserAuthAttempt } from './browser-auth-attempt'
import { postBrowserAuth } from './browser-auth-upstream'
import { changedBrowserContext, unavailableBrowserContext } from './browser-binding.server'
import { ContextRequestError } from './context-errors'
import type { ProductWebContext } from './product-web-context.server'

import 'server-only'

/** Only this abandoned login may be retired. A published result belongs to its owner. */
export async function retirePendingSignIn(
  request: Request,
  context: ProductWebContext,
  record: Extract<BrowserAuthAttempt, { flow: unknown }>,
  forRegistration = false
) {
  const exactSignIn =
    record.standaloneSignIn ||
    (!forRegistration && (record.state === 'staged' || record.consoleEntry?.proof))
  if (!exactSignIn || (forRegistration && (record.invitation || record.intent === 'register')))
    throw changedBrowserContext()
  const result = await postBrowserAuth(
    request,
    context,
    record,
    '/auth/mfa/publication/retire',
    {
      purpose: record.flow.purpose,
      operationId: record.completionId,
      ...(forRegistration && { forRegistration: true }),
      ...(record.state === 'flow' && { openSignIn: true }),
    },
    record.flow.continuation
  )
  if (
    result.status === 403 &&
    (result.body as { errorCode?: string } | null)?.errorCode ===
      AuthErrorCode.PUBLIC_SIGNUP_DISABLED
  )
    throw new ContextRequestError(403, AuthErrorCode.PUBLIC_SIGNUP_DISABLED)
  const parsed = publicationStatusSchema.safeParse(result.body)
  if (result.status !== 200 || !parsed.success) throw unavailableBrowserContext()
  if (parsed.data.state === 'published' && !forRegistration) return false
  if (parsed.data.state !== 'retired') throw changedBrowserContext()
  return true
}
