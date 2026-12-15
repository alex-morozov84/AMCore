import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import messages from '../../../messages/en.json'
import { consolePasskeyChoice } from '../lib/console-step-up-mutation'
import { PasskeyFeature } from '../lib/passkey-feature'

import { ConsoleStepUpDialog } from './console-step-up-dialog'

const meta = {
  title: 'shared/ui/ConsoleStepUpDialog',
  component: ConsoleStepUpDialog,
  decorators: [
    (Story) => (
      <PasskeyFeature enabled>
        <Story />
      </PasskeyFeature>
    ),
  ],
  args: { phase: { kind: 'open' }, isSubmitting: false, onSubmit: fn(), onClose: fn() },
} satisfies Meta<typeof ConsoleStepUpDialog>
export default meta
type Story = StoryObj<typeof meta>

export const PasskeyChoice: Story = {
  async play({ args }) {
    const dialog = within(await screen.findByRole('dialog'))
    const field = dialog.getByLabelText(messages.console.stepUpAccountPassword, { exact: true })
    await userEvent.type(field, 'discard-this-password')
    await userEvent.click(dialog.getByRole('radio', { name: messages.console.passkeyConfirm }))
    await expect(field).not.toBeInTheDocument()
    await userEvent.click(dialog.getByRole('radio', { name: messages.console.loginPassword }))
    await expect(
      dialog.getByLabelText(messages.console.stepUpAccountPassword, { exact: true })
    ).toHaveValue('')
    await userEvent.click(dialog.getByRole('radio', { name: messages.console.passkeyConfirm }))
    await userEvent.click(dialog.getByRole('button', { name: messages.console.passkeyConfirm }))
    await expect(args.onSubmit).toHaveBeenCalledWith(consolePasskeyChoice)
  },
}

export const ContinueWithMfa: Story = {
  args: {
    phase: {
      kind: 'proof',
      flow: {
        kind: 'proof_required',
        flowBinding: '00000000-0000-4000-8000-000000000000',
        expiresAt: '2026-12-14T20:00:00.000Z',
        requiredProofs: ['second_factor'],
      },
    },
  },
  async play() {
    const dialog = within(await screen.findByRole('dialog'))
    await waitFor(() =>
      expect(dialog.getByText(messages.accountMfa.verifyDescription)).toBeVisible()
    )
    await expect(
      dialog.queryByLabelText(messages.console.stepUpAccountPassword, { exact: true })
    ).not.toBeInTheDocument()
  },
}
