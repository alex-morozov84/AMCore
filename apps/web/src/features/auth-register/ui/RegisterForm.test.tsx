import { renderToStaticMarkup } from 'react-dom/server'
import { NextIntlClientProvider } from 'next-intl'
import { AuthErrorCode, DEFAULT_LOCALE, SERVED_LOCALES } from '@amcore/shared'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as authModule from '@/shared/api/auth-api'
import { ApiNetworkError, ApiRequestError } from '@/shared/api/http-client'

import { registerFormMessages as enMessages } from './register-form-test-messages'
import { RegisterForm } from './RegisterForm'

vi.mock('@/shared/api/auth-api', async (importOriginal) => ({
  ...(await importOriginal<typeof authModule>()),
  authApi: { register: vi.fn() },
}))
vi.mock('@/shared/lib/route-progress/use-route-progress-router', () => ({
  useRouteProgressRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/shared/ui/route-progress-link', () => ({
  RouteProgressLink: ({
    href,
    children,
    className,
  }: {
    href: string
    children: React.ReactNode
    className?: string
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}))

const { authApi } = authModule

const failure = (status: number, errorCode?: string) =>
  new ApiRequestError(status, {
    statusCode: status,
    message: 'x',
    errorCode,
    timestamp: new Date(0).toISOString(),
    path: '/api/auth/register',
    method: 'POST',
  } as never)

function registration(locale: (typeof SERVED_LOCALES)[number] = DEFAULT_LOCALE) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  return (
    <NextIntlClientProvider locale={locale} messages={enMessages}>
      <QueryClientProvider client={client}>
        <RegisterForm />
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
}

function renderForm(locale?: (typeof SERVED_LOCALES)[number]) {
  return render(registration(locale))
}

it('keeps credentials out of native submissions before JavaScript is ready', () => {
  const html = renderToStaticMarkup(registration())
  const form = new DOMParser().parseFromString(html, 'text/html').querySelector('form')!
  expect(form.method).toBe('post')
  for (const selector of [
    'input[name=name]',
    'input[name=email]',
    'input[name=password]',
    'button[type=submit]',
  ]) {
    expect(form.querySelector(selector)?.hasAttribute('disabled')).toBe(true)
  }
})

async function submitValidForm() {
  const t = enMessages.auth
  const user = userEvent.setup()
  await user.type(screen.getByLabelText(t.name), 'Jane Doe')
  await user.type(screen.getByLabelText(t.email), 'jane@example.com')
  await user.type(screen.getByLabelText(t.password, { exact: true }), 'Correct1Horse')
  await user.click(screen.getByRole('button', { name: t.register }))
}

/** Rejects after the caller has attached its handler, as a real network failure does. */
function rejectRegister(error: unknown) {
  vi.mocked(authApi.register).mockImplementation(
    () => new Promise((_resolve, reject) => setTimeout(() => reject(error), 0))
  )
}

beforeEach(() => {
  vi.mocked(authApi.register).mockReset()
})
afterEach(cleanup)

it('submits the displayed locale with an ordinary registration', async () => {
  const locale = SERVED_LOCALES.find((value) => value !== DEFAULT_LOCALE) ?? DEFAULT_LOCALE
  rejectRegister(failure(503, AuthErrorCode.REGISTRATION_SIGN_IN_REQUIRED))
  renderForm(locale)
  await submitValidForm()
  await screen.findByRole('status')
  expect(vi.mocked(authApi.register).mock.calls[0]?.[0].locale).toBe(locale)
})

describe('RegisterForm after a failed registration', () => {
  it('shows one created-account notice, locks the form and offers sign-in', async () => {
    const messages = enMessages
    rejectRegister(failure(503, AuthErrorCode.REGISTRATION_SIGN_IN_REQUIRED))
    renderForm()
    await submitValidForm()

    const notice = await screen.findByRole('status')
    expect(notice).toHaveTextContent(messages.errors.REGISTRATION_SIGN_IN_REQUIRED)
    expect(notice).toHaveFocus()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByLabelText(messages.auth.password, { exact: true })).toHaveValue('')
    expect(screen.getByLabelText(messages.auth.password, { exact: true })).toBeDisabled()
    expect(screen.getByLabelText(messages.auth.email)).toBeDisabled()
    expect(screen.queryByRole('button', { name: messages.auth.register })).not.toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: messages.auth.registrationCreatedLink })
    ).toHaveAttribute('href', '/login')
    expect(authApi.register).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(messages.auth.registrationUnknownHelp)).not.toBeInTheDocument()
  })

  it.each([
    ['a server error', failure(500)],
    ['an unavailable backend', failure(503)],
    ['a lost connection', new ApiNetworkError(new TypeError('Failed to fetch'))],
  ])('keeps the form usable and adds neutral help after %s', async (_label, error) => {
    rejectRegister(error)
    renderForm()
    await submitValidForm()

    expect(await screen.findByText(enMessages.auth.registrationUnknownHelp)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText(enMessages.errors.REGISTRATION_SIGN_IN_REQUIRED)).toBeNull()
    expect(screen.getByRole('button', { name: enMessages.auth.register })).toBeEnabled()
  })

  it('never claims creation for an existing email', async () => {
    rejectRegister(failure(409, AuthErrorCode.EMAIL_ALREADY_EXISTS))
    renderForm()
    await submitValidForm()

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(enMessages.errors.EMAIL_ALREADY_EXISTS)
    )
    expect(screen.queryByText(enMessages.auth.registrationUnknownHelp)).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
