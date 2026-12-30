'use client'

import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { useEffect, useState } from 'react'

import {
  membersClient,
  organizationContextClient as context,
} from '@/entities/organization-context'
import { AccountMfaController, browserMfaAdapter, loginPublication } from '@/features/account-mfa'
import {
  ActiveBrowserSessionError,
  authActions,
  authApi,
  PendingBrowserFlowError,
} from '@/shared/api/auth-api'
import { establishmentConsoleClient } from '@/shared/api/console/establishment-client'
import { ApiRequestError } from '@/shared/api/http-client'
import { markPortalSessionChanged } from '@/shared/api/portal-session-marker'
import { publishCurrentUser } from '@/shared/api/query-session'
import { markProductAdminSessionChanged } from '@/shared/api/session-change'
import connections from '@/shared/lib/csp/development-connections.json'
import { Alert, AlertDescription } from '@/shared/ui/alert'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card'
import { Spinner } from '@/shared/ui/spinner'

type Grant = {
  area: string
  id: string
  email: string
  password: string
  org?: string
  locale: string
  next?: string
  target: string
  entry: string
}
function ensure(ok: unknown): asserts ok {
  if (!ok) throw new Error()
}
async function request<T>(token: string, signal: AbortSignal): Promise<T> {
  const map: Record<string, string> = connections
  const page = Object.keys(map).find((url) => new URL(url).origin === location.origin)
  const origin = page ? map[page] : location.origin
  const response = await fetch(origin + '/stand-grant', {
    method: 'POST',
    body: token,
    signal,
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
  })
  ensure(response.ok)
  return response.json()
}

async function verify(binding: string, g: Grant, signal: AbortSignal) {
  const c = new AccountMfaController(browserMfaAdapter('/auth/mfa', binding))
  const current = () => {
    signal.throwIfAborted()
    const { view, error, phase } = c.getSnapshot()
    ensure(
      !error &&
        phase === 'ready' &&
        view?.kind === 'flow' &&
        view.flowBinding === binding &&
        view.purpose === 'login' &&
        !view.invitationFlowId
    )
    return view
  }
  await c.inspect()
  const v = current()
  ensure(g.next && v.state === 'verify_required' && v.requiredProofs.join() === 'second_factor')
  const { code } = await request<{ code: string }>(g.next, signal)
  signal.throwIfAborted()
  await c.command({ action: 'verify', proof: { method: 'totp', code } })
  while (loginPublication(current()) === 'settle_login') await c.command({ action: 'settle_login' })
  ensure(loginPublication(current()) === 'confirmed')
}

async function login(token: string, client: QueryClient, signal: AbortSignal, waiting: () => void) {
  const g = await request<Grant>(token, signal)
  ensure(g.entry === location.href && new URL(g.target).origin === location.origin)
  const staff = g.area === 'staff',
    operator = g.area === 'console'
  let expected: string | undefined
  try {
    signal.throwIfAborted()
    const api = staff ? authActions('/product-admin/auth') : authApi
    const result = await api.login({ email: g.email, password: g.password })
    signal.throwIfAborted()
    if ('kind' in result) {
      ensure(operator)
      client.clear()
      waiting()
      await verify(result.flowBinding, g, signal)
    } else {
      ensure(!operator && result.user.id === g.id && result.user.email === g.email)
      expected = result.contextSession
      ensure(await publishCurrentUser(client, result, () => !signal.aborted))
      if (staff) markProductAdminSessionChanged()
      else markPortalSessionChanged()
    }
  } catch (error) {
    if (!(error instanceof ActiveBrowserSessionError)) throw error
    expected = error.contextSession
  }
  const { actor, binding } = await (operator
    ? establishmentConsoleClient.session(signal).catch((error) => {
        if (expected && error instanceof ApiRequestError && error.status === 403)
          throw new Error('conflict')
        throw error
      })
    : context.bootstrap(signal))
  if (actor.id !== g.id || actor.email !== g.email || (expected && expected !== binding))
    throw new Error('conflict')
  if (staff) {
    const id = g.org
    ensure(id)
    const result = await context.authority(
      { kind: 'selected', id, locale: g.locale },
      binding,
      signal
    )
    ensure(
      result.binding === binding &&
        'organization' in result.data &&
        result.data.organization.id === id
    )
    const roles = await membersClient.roles(
      binding,
      id,
      g.id,
      { page: 1, search: '', section: 'assigned' },
      signal
    )
    ensure(roles.assignedRoles?.some((r) => r.isSystem && r.name === 'ADMIN'))
  }
  signal.throwIfAborted()
  location.replace(g.target)
}

export default function Login() {
  const ru = useLocale() === 'ru'
  const client = useQueryClient()
  const [status, set] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    const start = () => {
      if (abort.signal.aborted || document.hidden || window.top !== window) return
      const token = location.hash.slice(1)
      history.replaceState(null, '', location.pathname)
      document.removeEventListener('visibilitychange', start)
      if (!/^[\w-]{43}$/.test(token)) return set(3)
      void login(token, client, abort.signal, () => set(1)).catch((e) =>
        set(e instanceof PendingBrowserFlowError || e.message === 'conflict' ? 2 : 3)
      )
    }
    const stop = () => abort.abort()
    window.addEventListener('pagehide', stop)
    document.addEventListener('visibilitychange', start)
    queueMicrotask(start)
    return () => {
      stop()
      window.removeEventListener('pagehide', stop)
      document.removeEventListener('visibilitychange', start)
    }
  }, [client])
  const text = ru
    ? [
        'Проверяем доступ…',
        'Ожидаем новый код…',
        'Уже открыт другой аккаунт или начат вход. Сохраните работу.',
        'Проверьте вход на стенде или запросите новую ссылку.',
      ]
    : [
        'Checking access…',
        'Waiting for a new code…',
        'Another account or sign-in is active. Save your work.',
        'Check your session or request a new link.',
      ]
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle as="h1">{ru ? 'Вход в предпросмотр' : 'Preview sign-in'}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {status < 2 ? (
            <p role="status" className="flex items-center gap-2">
              <Spinner />
              {text[status]}
            </p>
          ) : (
            <Alert>
              <AlertDescription>{text[status]}</AlertDescription>
            </Alert>
          )}
          <a className="underline" href="./">
            {ru ? 'Открыть стенд' : 'Open preview'}
          </a>
        </CardContent>
      </Card>
    </main>
  )
}
