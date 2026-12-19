import { expect, type Page } from '@playwright/test'

import { messages } from '../shared/product-settings'

export async function inviteFromPanel(page: Page, recipient: string) {
  await page
    .getByRole('button', { name: messages.organizationInvitations.invite, exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('checkbox', { name: 'MEMBER', exact: true })).toBeChecked()
  await dialog.getByLabel(messages.auth.email, { exact: true }).fill(recipient)
  await dialog
    .getByRole('button', { name: messages.organizationInvitations.invite, exact: true })
    .click()
  await expect(dialog).not.toBeVisible()
}
