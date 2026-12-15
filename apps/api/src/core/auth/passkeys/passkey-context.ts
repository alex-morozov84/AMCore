import type { Request } from 'express'

import type { EnvService } from '../../../env/env.service.js'
import { browserSessionContext } from '../../frontend-context/browser-session-context.service.js'
import { browserFrontendContext } from '../../frontend-context/frontend-context.service.js'
import { resolveFrontendPlacement } from '../../frontend-context/frontend-placement.js'

import type { PasskeyRequest } from './passkey-attempt.js'
import { changedPasskey } from './passkey-wire.js'

/** Only the trusted BFF supplies host and browser capabilities. Raw Origin alone cannot admit a request. */
export function passkeyContext(
  req: Request,
  env: EnvService
): { origin: string; transport: NonNullable<ReturnType<typeof browserSessionContext>> } {
  const transport = browserSessionContext(req)
  const origin = req.headers.origin
  if (!transport || typeof origin !== 'string') throw changedPasskey()
  if (transport.audience !== 'console') {
    const frontend = browserFrontendContext(req)
    const placement = resolveFrontendPlacement(env)
    if (
      !frontend ||
      origin !== placement[frontend.frontend] ||
      (transport.audience === 'staff'
        ? frontend.frontend !== 'admin' || placement.admin === placement.site
        : frontend.frontend === 'admin' && placement.admin !== placement.site)
    )
      throw changedPasskey()
  }
  return { origin, transport }
}

export function passkeyBrowser(req: Request, env: EnvService): PasskeyRequest {
  const { origin, transport } = passkeyContext(req, env)
  if (!transport.binding) throw changedPasskey()
  return { origin, browser: transport.binding }
}
