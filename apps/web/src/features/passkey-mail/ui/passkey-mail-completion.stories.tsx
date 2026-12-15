import { AuthErrorCode } from '@amcore/shared'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { http, HttpResponse } from 'msw'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import messages from '../../../../messages/en.json'

import { PasskeyMailCompletion } from './passkey-mail-completion'

const meta = {
  title: 'features/passkey-mail/Completion',
  component: PasskeyMailCompletion,
  args: {
    base: '/auth',
    enabled: true,
    loginHref: '/login',
    restartHref: '/forgot-password?recovery=access',
    purpose: 'loss',
    token: '0'.repeat(64),
    passwordRequirements: messages.auth.passwordRequirements,
  },
  beforeEach({ msw }) {
    msw.use(
      http.post('/api/auth/browser-context', () =>
        HttpResponse.json({ attemptId: 'demo-attempt' })
      ),
      http.post('/api/auth/passkeys', () =>
        HttpResponse.json({ errorCode: AuthErrorCode.TOKEN_INVALID }, { status: 401 })
      )
    )
  },
} satisfies Meta<typeof PasskeyMailCompletion>

export default meta
type Story = StoryObj<typeof meta>

const checkPassword: NonNullable<Story['play']> = async ({ canvasElement }) => {
  const canvas = within(canvasElement)
  const choosePassword = canvas.queryByRole('button', { name: messages.passkeys.choosePassword })
  if (choosePassword) await userEvent.click(choosePassword)
  const input = canvas.getByLabelText(messages.passkeys.newPassword, { exact: true })
  const submit = canvas.getByRole('button', { name: messages.passkeys.setPassword })
  await userEvent.type(input, 'x')
  await userEvent.click(submit)
  await waitFor(() => expect(canvas.getByText('Must be at least 8 characters.')).toBeVisible())
  await expect(input).toHaveFocus()
  await userEvent.click(canvas.getByRole('button', { name: messages.common.showPassword }))
  await expect(input).toHaveAttribute('type', 'text')
  await userEvent.click(canvas.getByRole('button', { name: messages.common.hidePassword }))
  await expect(input).toHaveAttribute('type', 'password')
  await userEvent.clear(input)
  await userEvent.type(input, 'PreviewPassword1')
  await userEvent.click(submit)
  await waitFor(() => expect(canvas.getByText(messages.errors.TOKEN_INVALID)).toBeVisible())
  await expect(input).not.toBeInTheDocument()
}

export const Recovery: Story = { play: checkPassword }

const checkSignedInRecovery: NonNullable<Story['play']> = async ({ canvasElement }) => {
  const canvas = within(canvasElement)
  await expect(canvas.getByText(messages.passkeys.recoverySignOut)).toBeVisible()
  await expect(canvas.getByRole('button', { name: messages.auth.logout })).toBeVisible()
  await expect(canvas.queryByRole('button', { name: messages.passkeys.createKey })).toBeNull()
  await expect(canvas.queryByRole('button', { name: messages.passkeys.choosePassword })).toBeNull()
  await expect(canvas.queryByLabelText(messages.passkeys.newPassword, { exact: true })).toBeNull()
}

export const SignedInRecovery: Story = {
  args: { contextSession: 'demo-session' },
  play: checkSignedInRecovery,
}

export const SignedInRecoveryWhileDisabled: Story = {
  args: { ...SignedInRecovery.args, enabled: false },
  play: checkSignedInRecovery,
}

export const FirstPassword: Story = {
  args: { purpose: 'firstPassword', contextSession: 'demo-session' },
  play: checkPassword,
}
export const SignupExpiredLink: Story = {
  args: { purpose: 'signup' },
  async play({ canvasElement }) {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: messages.passkeys.createKey }))
    await waitFor(() => expect(canvas.getByText(messages.errors.TOKEN_INVALID)).toBeVisible())
  },
}
