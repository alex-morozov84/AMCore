import { productAdminPath } from '@amcore/shared'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'

import messages from '../../../../messages/en.json'

import { ProductAdminLoginForm } from './login-form'

const meta = {
  title: 'app/product-admin/SignIn',
  component: ProductAdminLoginForm,
  args: { destination: productAdminPath('/organizations'), passkeys: true },
} satisfies Meta<typeof ProductAdminLoginForm>
export default meta
type Story = StoryObj<typeof meta>

export const PasskeyAndRecovery: Story = {
  async play({ canvasElement }) {
    const canvas = within(canvasElement)
    await expect(
      await canvas.findByRole('button', { name: messages.auth.passkeySignIn })
    ).toBeVisible()
    await expect(canvas.getByRole('link', { name: messages.auth.passkeyRecovery })).toHaveAttribute(
      'href',
      expect.stringContaining(`${productAdminPath('/forgot-password')}?recovery=access`)
    )
  },
}

export const RecoveryAfterDisabling: Story = {
  args: { passkeys: false, passkeyRecovery: true },
  async play({ canvasElement }) {
    const canvas = within(canvasElement)
    await expect(
      canvas.queryByRole('button', { name: messages.auth.passkeySignIn })
    ).not.toBeInTheDocument()
    await expect(
      await canvas.findByRole('link', { name: messages.auth.accessRecoveryLink })
    ).toHaveAttribute(
      'href',
      expect.stringContaining(`${productAdminPath('/forgot-password')}?recovery=access`)
    )
  },
}
