import { timeModeSchema } from '@amcore/shared'

import { readContextJson } from './context-body-budget'
import { ContextRequestError } from './context-errors'
import { type ContextExecutorDeps, executeContextOperation } from './context-executor'
import { contextRoute } from './context-route'
import { contextRouteInput } from './context-route-input'

import 'server-only'

export function timeModeRoute(request: Request, deps: ContextExecutorDeps, origin: string) {
  return contextRoute(request, async () => {
    const write = request.method === 'PATCH'
    if (
      new URL(request.url).search ||
      request.headers.has('content-encoding') ||
      (!write && request.body)
    )
      throw new ContextRequestError(400, 'BAD_REQUEST')
    if (write && request.headers.get('origin') !== origin)
      throw new ContextRequestError(403, 'AUTH_ORIGIN_REJECTED')
    let body
    if (write) {
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? ''))
        throw new ContextRequestError(400, 'BAD_REQUEST')
      const parsed = timeModeSchema.safeParse(await readContextJson(request.body, 256))
      if (!parsed.success) throw new ContextRequestError(400, 'BAD_REQUEST')
      body = parsed.data
    }
    return executeContextOperation(
      {
        path: '/api/v1/auth/me/time-mode',
        method: write ? 'PATCH' : 'GET',
        body,
        schema: timeModeSchema,
        successStatus: 200,
        responseBytes: 4096,
      },
      contextRouteInput(request),
      deps
    )
  })
}
