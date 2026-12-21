import { NextIntlClientProvider } from 'next-intl'
import { AuthErrorCode } from '@amcore/shared'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { expect, fireEvent, fn, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { ApiRequestError } from '@/shared/api/http-client'

import messages from '../../../../messages/en.json'
import ru from '../../../../messages/ru.json'

import { PasskeySettings } from './passkey-settings'
import { PasskeySettingsDialog } from './passkey-settings-dialog'

const endpoint = '/api/auth/passkeys'
const check = fn()
const restartCreation = fn()
const save = fn()
const addOptions = fn()
const revokeProof = fn()
const device = {
  id: 'YQ',
  name: 'Test device',
  rpId: 'example.test',
  createdAt: '2026-01-01T00:00:00Z',
  lastUsedAt: null,
}
const retained = { ...device, id: 'Yg', name: 'Other test device' }
const buffer = new Uint8Array([97]).buffer
const credential = {
  id: device.id,
  rawId: buffer,
  type: 'public-key',
  authenticatorAttachment: 'platform' as const,
  getClientExtensionResults: () => ({}),
  toJSON: () => {
    throw new Error('The browser fixture supplies the binary credential fields')
  },
}

function factorRequired() {
  return HttpResponse.json(
    {
      kind: 'proof_required',
      flowBinding: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requiredProofs: ['second_factor'],
    },
    { status: 202 }
  )
}

function inventory(credentials: (typeof device)[], hasPassword: boolean) {
  return HttpResponse.json({
    enabled: true,
    currentRpId: device.rpId,
    hasPassword,
    emailVerified: true,
    limit: 10,
    credentials,
  })
}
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
    addOptions.mockClear()
    let confirmed = false
    let saved = false
    const create = spyOn(navigator.credentials, 'create').mockResolvedValue({
      ...credential,
      response: {
        attestationObject: buffer,
        clientDataJSON: buffer,
        getAuthenticatorData: () => buffer,
        getPublicKey: () => null,
        getPublicKeyAlgorithm: () => -7,
        getTransports: () => ['internal'],
      },
    } as PublicKeyCredential)
    msw.use(
      http.post(endpoint, async ({ request }) => {
        const { action, input } = (await request.json()) as {
          action: string
          input?: { proof?: unknown }
        }
        if (action === 'list') return inventory(saved ? [device] : [], true)
        if (action === 'addOptions') {
          addOptions(input)
          if (!confirmed) return factorRequired()
          return HttpResponse.json({
            attemptId: 'fixture-attempt',
            options: { challenge: 'YQ', user: { id: 'YQ' } },
          })
        }
        if (action === 'stepUpProof') {
          check(input)
          confirmed = true
          return input?.proof ? HttpResponse.error() : new HttpResponse(null, { status: 204 })
        }
        if (action === 'addVerify') {
          saved = true
          return HttpResponse.json(device)
        }
        return new HttpResponse(null, { status: 400 })
      })
    )
    return () => create.mockRestore()
  },
  async play({ canvasElement }) {
    const body = within(canvasElement.ownerDocument.body)
    const dialog = within(await body.findByRole('dialog'))
    await userEvent.type(dialog.getByLabelText(messages.passkeys.keyName), 'Test device')
    await userEvent.type(dialog.getByLabelText(messages.passkeys.password), 'FixturePassword1!')
    await userEvent.click(dialog.getByRole('button', { name: messages.passkeys.confirmIdentity }))
    const code = await dialog.findByLabelText(messages.accountMfa.appCode)
    await fireEvent.input(code, { target: { value: '123456' } })
    await waitFor(() => expect(code).toHaveValue('123456'))
    await userEvent.click(dialog.getByRole('button', { name: messages.accountMfa.continue }))
    await userEvent.click(
      await dialog.findByRole('button', { name: messages.accountMfa.checkResult })
    )
    await expect(
      await dialog.findByText(messages.passkeys.confirmPasswordAfterFactor)
    ).toBeVisible()
    await expect(check).toHaveBeenCalledTimes(2)
    await expect(check.mock.calls[0]?.[0]).toHaveProperty('proof')
    await expect(check.mock.calls[1]?.[0]).not.toHaveProperty('proof')
    await expect(dialog.getByLabelText(messages.passkeys.keyName)).toHaveValue('Test device')
    const password = dialog.getByLabelText(messages.passkeys.password)
    await expect(password).toHaveValue('')
    await waitFor(() => expect(password).toHaveFocus())
    await expect(
      dialog.queryByRole('button', { name: messages.passkeys.createKey })
    ).not.toBeInTheDocument()
    await expect(addOptions).toHaveBeenCalledTimes(1)
    await userEvent.type(password, 'FixturePassword1!')
    await userEvent.click(dialog.getByRole('button', { name: messages.passkeys.confirmIdentity }))
    await waitFor(() => expect(addOptions).toHaveBeenCalledTimes(2))
    await expect(addOptions.mock.lastCall?.[0]).toEqual({
      name: device.name,
      password: 'FixturePassword1!',
    })
    await userEvent.click(await dialog.findByRole('button', { name: messages.passkeys.createKey }))
    await expect(await body.findByText(messages.passkeys.addedNotice)).toBeVisible()
    await expect(await within(canvasElement).findByText(device.name)).toBeVisible()
  },
}

export const RevokeAfterFactor: Story = {
  args: { openSetup: false },
  decorators: [
    (Story) => (
      <NextIntlClientProvider locale="ru" messages={ru} timeZone="UTC">
        <Story />
      </NextIntlClientProvider>
    ),
  ],
  beforeEach({ msw }) {
    revokeProof.mockClear()
    let confirmed = false
    let revoked = false
    const get = spyOn(navigator.credentials, 'get').mockResolvedValue({
      ...credential,
      id: retained.id,
      rawId: new Uint8Array([98]).buffer,
      response: {
        authenticatorData: buffer,
        clientDataJSON: buffer,
        signature: buffer,
        userHandle: null,
      },
    } as PublicKeyCredential)
    msw.use(
      http.post(endpoint, async ({ request }) => {
        const { action, input } = (await request.json()) as {
          action: string
          input?: { proof?: unknown }
        }
        if (action === 'list') return inventory(revoked ? [retained] : [device, retained], false)
        if (action === 'proofOptions') {
          revokeProof(input)
          return HttpResponse.json({ attemptId: 'fixture-attempt', options: { challenge: 'YQ' } })
        }
        if (action === 'stepUpProof') {
          confirmed = true
          return input?.proof ? HttpResponse.error() : new HttpResponse(null, { status: 204 })
        }
        if (action === 'proofVerify') {
          if (!confirmed) return factorRequired()
          revoked = true
          return HttpResponse.json({ kind: 'revoke' })
        }
        return new HttpResponse(null, { status: 400 })
      })
    )
    return () => get.mockRestore()
  },
  async play({ canvasElement }) {
    const body = within(canvasElement.ownerDocument.body)
    const canvas = within(canvasElement)
    await userEvent.click(
      await canvas.findByRole('button', {
        name: ru.passkeys.rowActions.replace('{name}', device.name),
      })
    )
    await userEvent.click(await body.findByRole('menuitem', { name: ru.passkeys.revoke }))
    const dialog = within(await body.findByRole('dialog'))
    const sessions = () => dialog.getByRole('checkbox', { name: ru.passkeys.endSessions })
    await userEvent.click(sessions())
    await userEvent.click(dialog.getByRole('button', { name: ru.passkeys.revoke }))
    const code = await dialog.findByLabelText(ru.accountMfa.appCode)
    await fireEvent.input(code, { target: { value: '123456' } })
    await waitFor(() => expect(code).toHaveValue('123456'))
    await userEvent.click(dialog.getByRole('button', { name: ru.accountMfa.continue }))
    await userEvent.click(await dialog.findByRole('button', { name: ru.accountMfa.checkResult }))
    await waitFor(() => expect(dialog.getByText(ru.passkeys.confirmKeyAfterFactor)).toBeVisible())
    await expect(sessions()).toBeChecked()
    await expect(revokeProof).toHaveBeenCalledTimes(1)
    await expect(revokeProof).toHaveBeenCalledWith({
      action: 'revoke',
      id: device.id,
      endSessions: true,
    })
    await expect(canvas.getByText(device.name)).toBeInTheDocument()
    await userEvent.click(sessions())
    await userEvent.click(dialog.getByRole('button', { name: ru.passkeys.revoke }))
    await expect(await canvas.findByText(ru.passkeys.revokedNotice)).toBeVisible()
    await waitFor(() => expect(canvas.queryByText(device.name)).not.toBeInTheDocument())
    await expect(canvas.getByText(retained.name)).toBeVisible()
    await expect(revokeProof.mock.lastCall?.[0]).toMatchObject({ endSessions: false })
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
