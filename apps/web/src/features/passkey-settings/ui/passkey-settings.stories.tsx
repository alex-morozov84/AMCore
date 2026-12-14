import { AuthErrorCode } from '@amcore/shared'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { expect, fn, userEvent, within } from 'storybook/test'

import { ApiRequestError } from '@/shared/api/http-client'

import messages from '../../../../messages/en.json'

import { PasskeySettings } from './passkey-settings'
import { PasskeySettingsDialog } from './passkey-settings-dialog'

const endpoint = '/api/auth/passkeys'
const check = fn()
const restartCreation = fn()
const save = fn()
const meta = {
  title: 'features/passkey-settings/Confirmation',
  component: PasskeySettings,
  args: {
    base: '/auth',
    loginHref: '/login',
    owner: { userId: 'fixture-user', contextSession: 'fixture-session' },
    openSetup: true,
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={new QueryClient()}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof PasskeySettings>

export default meta
type Story = StoryObj<typeof meta>

export const LostFactorResponse: Story = {
  beforeEach({ msw }) {
    check.mockClear()
    msw.use(
      http.post(endpoint, async ({ request }) => {
        const { action, input } = (await request.json()) as {
          action: string
          input?: { proof?: unknown }
        }
        if (action === 'list')
          return HttpResponse.json({
            enabled: true,
            currentRpId: 'example.test',
            hasPassword: true,
            emailVerified: true,
            limit: 10,
            credentials: [],
          })
        if (action === 'addOptions')
          return HttpResponse.json(
            {
              kind: 'proof_required',
              flowBinding: crypto.randomUUID(),
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
              requiredProofs: ['second_factor'],
            },
            { status: 202 }
          )
        if (action === 'stepUpProof') {
          check(input)
          return input?.proof ? HttpResponse.error() : new HttpResponse(null, { status: 204 })
        }
        return new HttpResponse(null, { status: 400 })
      })
    )
  },
  async play({ canvasElement }) {
    const body = within(canvasElement.ownerDocument.body)
    const dialog = within(await body.findByRole('dialog'))
    await userEvent.type(dialog.getByLabelText(messages.passkeys.keyName), 'Test device')
    await userEvent.type(dialog.getByLabelText(messages.passkeys.password), 'FixturePassword1!')
    await userEvent.click(dialog.getByRole('button', { name: messages.passkeys.confirmIdentity }))
    await userEvent.type(await dialog.findByLabelText(messages.accountMfa.appCode), '123456')
    await userEvent.click(dialog.getByRole('button', { name: messages.accountMfa.continue }))
    await userEvent.click(
      await dialog.findByRole('button', { name: messages.accountMfa.checkResult })
    )
    await expect(await dialog.findByText(messages.passkeys.continueAfterConfirmation)).toBeVisible()
    await expect(check).toHaveBeenCalledTimes(2)
    await expect(check.mock.calls[0]?.[0]).toHaveProperty('proof')
    await expect(check.mock.calls[1]?.[0]).not.toHaveProperty('proof')
    await expect(dialog.getByLabelText(messages.passkeys.keyName)).toHaveValue('Test device')
  },
}

export const ExpiredCreation: Story = {
  render: () => (
    <PasskeySettingsDialog
      value={{ kind: 'add', method: 'key', name: 'Test device', password: '' }}
      readyToCreate
      pending={false}
      error={
        new ApiRequestError(409, {
          statusCode: 409,
          errorCode: AuthErrorCode.PASSKEY_CONFIRMATION_EXPIRED,
          message: 'Expired in the test fixture',
          timestamp: new Date().toISOString(),
          path: endpoint,
          method: 'POST',
        })
      }
      flow={null}
      proofPending={false}
      proofErrorAt={0}
      confirmed={false}
      canUseKey
      hasPassword={false}
      finalFocus={() => null}
      onProof={fn()}
      onChange={fn()}
      onRestart={restartCreation}
      onClose={fn()}
      onSave={save}
    />
  ),
  async play({ canvasElement }) {
    const body = within(canvasElement.ownerDocument.body)
    const dialog = within(await body.findByRole('dialog'))
    await expect(dialog.getByRole('alert')).toHaveTextContent(
      messages.errors.PASSKEY_CONFIRMATION_EXPIRED
    )
    await expect(dialog.queryByLabelText(messages.passkeys.password)).not.toBeInTheDocument()
    await expect(
      dialog.queryByRole('button', { name: messages.passkeys.createKey })
    ).not.toBeInTheDocument()
    await userEvent.click(
      dialog.getByRole('button', { name: messages.passkeys.restartConfirmation })
    )
    await expect(restartCreation).toHaveBeenCalledOnce()
    await expect(save).not.toHaveBeenCalled()
  },
}
