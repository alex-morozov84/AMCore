import { NextIntlClientProvider } from 'next-intl'
import { DEFAULT_LOCALE } from '@amcore/shared'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import type * as AuthActions from '@/shared/api/auth-api'
import { ApiRequestError } from '@/shared/api/http-client'
import { PasskeyFeature } from '@/shared/lib/passkey-feature'

import { SignInAgainClient } from './sign-in-again-client'

const mocks = vi.hoisted(() => ({ login: vi.fn(), passkey: vi.fn(), replace: vi.fn() }))
vi.mock('@/shared/lib/route-progress/use-route-progress-router', () => ({
  useRouteProgressRouter: () => ({ replace: mocks.replace }),
}))
vi.mock('@/shared/api/auth-api', async (original) => ({
  ...(await original<typeof AuthActions>()),
  authActions: () => ({ login: mocks.login }),
}))
vi.mock('@/shared/api/passkey-sign-in', () => ({ passkeySignIn: mocks.passkey }))
vi.mock('@/features/auth-login', () => ({
  LoginForm: ({
    adapter,
    submitPasskey,
    forgotPasswordHref,
    passkeyRecovery,
  }: {
    adapter: { submit: (input: unknown) => Promise<unknown>; onMfaRequired: (flow: string) => void }
    submitPasskey?: (signal: AbortSignal) => Promise<{ flowBinding: string }>
    forgotPasswordHref?: string
    passkeyRecovery?: boolean
  }) => (
    <>
      <button
        onClick={() =>
          void adapter
            .submit({
              email: 'fixture@example.test',
              password: '<fake-password>',
            })
            .catch(() => {})
        }
      >
        Submit fixture
      </button>
      {submitPasskey && (
        <button
          onClick={() =>
            void submitPasskey(new AbortController().signal)
              .then(({ flowBinding }) => adapter.onMfaRequired(flowBinding))
              .catch(() => {})
          }
        >
          Submit key
        </button>
      )}
      {passkeyRecovery && forgotPasswordHref && <a href={forgotPasswordHref}>Recovery</a>}
    </>
  ),
}))
vi.mock('@/shared/ui/route-progress-link', () => ({ RouteProgressLink: () => null }))

it.each(['fixture', 'key'])(
  'offers a fresh Console entry after an unknown logout using %s',
  async (method) => {
    vi.clearAllMocks()
    const submit = method === 'key' ? mocks.passkey : mocks.login
    submit.mockRejectedValue(
      new ApiRequestError(401, {
        statusCode: 401,
        message: 'changed',
        errorCode: 'AUTH_CONTEXT_CHANGED',
        timestamp: '',
        path: '',
        method: '',
      })
    )
    render(
      <NextIntlClientProvider
        locale={DEFAULT_LOCALE}
        messages={{
          auth: {
            existingSignInHelp: 'Existing sign-in',
            existingSignInAction: 'Continue',
          },
        }}
      >
        <PasskeyFeature enabled>
          <SignInAgainClient
            passkeyRecovery
            placement={{
              apiBase: '/auth',
              mfaHref: '/mfa',
              destination: '/admin',
              entryKind: 'console',
              recovery: {
                href: '/admin/sign-in-again',
                description: 'Sign-out result is unknown',
                label: 'Start a new sign-in',
              },
            }}
            entryId={crypto.randomUUID()}
            returnEntryId={crypto.randomUUID()}
            locale={DEFAULT_LOCALE}
          />
        </PasskeyFeature>
      </NextIntlClientProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: `Submit ${method}` }))
    expect(await screen.findByRole('status')).toHaveTextContent('Sign-out result is unknown')
    expect(mocks.replace).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Start a new sign-in' }))
    const target = new URL(mocks.replace.mock.calls[0]![0], 'https://app.example.test')
    expect(target.pathname).toBe('/admin/sign-in-again')
    expect([...target.searchParams.keys()]).toEqual(['entryId'])
    expect(submit).toHaveBeenCalledTimes(1)
  }
)

it.each([
  { apiBase: '/auth', entryKind: 'console', returnEntryId: crypto.randomUUID(), mfaHref: '/mfa' },
  { apiBase: '/product-admin/auth', mfaHref: '/manage/mfa' },
] as const)(
  'continues key sign-in with its existing entry and MFA for $apiBase',
  async (placement) => {
    vi.clearAllMocks()
    mocks.passkey.mockResolvedValue({ flowBinding: 'fixture-flow' })
    const entryId = crypto.randomUUID()
    render(
      <NextIntlClientProvider locale={DEFAULT_LOCALE} messages={{ auth: {} }}>
        <PasskeyFeature enabled>
          <SignInAgainClient
            placement={{ ...placement, destination: '/' }}
            passkeys
            passkeyRecovery
            entryId={entryId}
            returnEntryId={'returnEntryId' in placement ? placement.returnEntryId : undefined}
            locale={DEFAULT_LOCALE}
          />
        </PasskeyFeature>
      </NextIntlClientProvider>
    )
    expect(mocks.passkey).not.toHaveBeenCalled()
    if (placement.apiBase === '/product-admin/auth') {
      expect(screen.getByRole('link', { name: 'Recovery' })).toHaveAttribute(
        'href',
        '/manage/forgot-password'
      )
    }
    fireEvent.click(screen.getByRole('button', { name: 'Submit key' }))
    await vi.waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith(`${placement.mfaHref}?flow=fixture-flow`)
    )
    expect(mocks.passkey).toHaveBeenCalledExactlyOnceWith(
      placement.apiBase,
      false,
      expect.any(AbortSignal),
      {
        entryId,
        locale: DEFAULT_LOCALE,
        entryKind: 'entryKind' in placement ? placement.entryKind : undefined,
        returnEntryId: 'returnEntryId' in placement ? placement.returnEntryId : undefined,
      }
    )
  }
)
