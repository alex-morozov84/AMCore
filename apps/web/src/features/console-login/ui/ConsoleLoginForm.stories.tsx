import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { delay, http, HttpResponse } from 'msw'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import { getConsolePublicApiPath } from '@/shared/lib/console-public-api-path'
import { PasskeyFeature } from '@/shared/lib/passkey-feature'

import messages from '../../../../messages/en.json'

import { ConsoleLoginForm } from './ConsoleLoginForm'

const meta = {
  title: 'features/console-login/ConsoleLoginForm',
  component: ConsoleLoginForm,
  decorators: [
    (Story) => (
      <PasskeyFeature enabled>
        <Story />
      </PasskeyFeature>
    ),
  ],
} satisfies Meta<typeof ConsoleLoginForm>
export default meta
type Story = StoryObj<typeof meta>

export const ExplicitPasskey: Story = {
  async play({ canvasElement }) {
    const canvas = within(canvasElement)
    await expect(
      await canvas.findByRole('button', { name: messages.console.passkeySignIn })
    ).toBeVisible()
    await expect(
      canvas.getByLabelText(messages.console.loginEmail, { exact: true })
    ).toHaveAttribute('autocomplete', 'email')
    await expect(
      canvas.getByLabelText(messages.console.loginPassword, { exact: true }).closest('form')
    ).toHaveAttribute('method', 'post')
  },
}

export const RetryKeepsFocus: Story = {
  beforeEach({ msw }) {
    msw.use(
      http.post(`/api${getConsolePublicApiPath('/auth/browser-context')}`, async () => {
        await delay(200)
        return HttpResponse.json({ errorCode: 'SERVICE_UNAVAILABLE' }, { status: 503 })
      })
    )
  },
  async play({ canvasElement }) {
    const canvas = within(canvasElement)
    const passkey = await canvas.findByRole('button', { name: messages.console.passkeySignIn })
    passkey.focus()
    await userEvent.keyboard('{Enter}')
    const alert = await canvas.findByRole('alert')
    await waitFor(() => expect(alert).toBeVisible())
    await expect(passkey).toHaveFocus()

    await userEvent.keyboard('{Enter}')
    const email = canvas.getByLabelText(messages.console.loginEmail, { exact: true })
    email.focus()
    await waitFor(() => expect(canvas.getByRole('alert')).toBeVisible())
    await expect(email).toHaveFocus()
  },
}
