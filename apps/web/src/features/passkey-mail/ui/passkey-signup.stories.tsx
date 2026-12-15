import { AuthErrorCode } from '@amcore/shared'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { http, HttpResponse } from 'msw'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import messages from '../../../../messages/en.json'

import { PasskeySignup } from './passkey-signup'

const meta = {
  title: 'features/passkey-mail/Signup',
  component: PasskeySignup,
} satisfies Meta<typeof PasskeySignup>

export default meta
type Story = StoryObj<typeof meta>

export const ValidationAndRetry: Story = {
  beforeEach({ msw }) {
    let requests = 0
    msw.use(
      http.post('/api/auth/passkeys', () => {
        requests += 1
        return requests === 1
          ? HttpResponse.json({ errorCode: AuthErrorCode.RATE_LIMIT_EXCEEDED }, { status: 429 })
          : new HttpResponse(null, { status: 204 })
      })
    )
  },
  async play({ canvasElement }) {
    const canvas = within(canvasElement)
    const email = canvas.getByLabelText(messages.passkeys.email, { exact: true })
    const submit = canvas.getByRole('button', { name: messages.passkeys.sendLink })
    await userEvent.type(email, 'incorrect')
    await userEvent.click(submit)
    await waitFor(() => expect(canvas.getByText(messages.validation.email)).toBeVisible())
    await expect(email).toHaveFocus()
    await userEvent.clear(email)
    await userEvent.type(email, 'example@preview.test')
    await userEvent.click(submit)
    await waitFor(() => expect(canvas.getByText(messages.errors.RATE_LIMIT_EXCEEDED)).toBeVisible())
    await userEvent.click(submit)
    await waitFor(() => expect(canvas.getByText(messages.passkeys.checkEmail)).toBeVisible())
  },
}
