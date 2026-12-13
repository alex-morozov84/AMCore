import { cache, type ReactNode } from 'react'

import { ContextRequestError } from '@/shared/api/bff/context-errors'
import { getOptionalSession } from '@/shared/api/bff/dal'

import { SessionWait } from './session-wait'

import 'server-only'

const responseId = cache(() => crypto.randomUUID())

/** Wrap only the admission promise. Rendering and resource errors belong to the page. */
export async function sessionAdmission<T>(read: Promise<T>) {
  try {
    return { admitted: true as const, session: await read }
  } catch (error) {
    if (!(error instanceof ContextRequestError && error.status === 429)) throw error
    return {
      admitted: false as const,
      fallback: <SessionWait response={responseId()} seconds={error.retryAfterSeconds} />,
    }
  }
}

/** Don't mount a second reader during a known wait. The page still enforces access
 * on every navigation and owns redirects and unexpected errors, even on first load. */
export async function SessionShell({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const result = await sessionAdmission(
    admin ? getOptionalSession('admin-auth') : getOptionalSession()
  ).catch(() => undefined)
  if (result && !result.admitted) return result.fallback
  return children
}
