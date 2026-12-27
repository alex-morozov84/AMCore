import { expect, type Page } from '@playwright/test'

// A redirect or a still-empty list cannot demonstrate that the secret was discarded.
export async function expectConcealedAfterReload(
  page: Page,
  name: string,
  organization: string,
  secret: string
) {
  const url = page.url()
  await page.reload()
  await expect(page).toHaveURL(url)
  const row = page.getByRole('row').filter({ hasText: name })
  await expect(row.getByRole('cell', { name: organization, exact: true })).toBeVisible()
  await expectSecretAbsent(page, secret)
}

export async function expectSecretAbsent(page: Page, secret: string) {
  expect((await page.content()).includes(secret)).toBe(false)
  const values = await page
    .locator('input, textarea')
    .evaluateAll((fields) =>
      fields.map((field) => (field as HTMLInputElement | HTMLTextAreaElement).value)
    )
  expect(values.some((value) => value.includes(secret))).toBe(false)
}
