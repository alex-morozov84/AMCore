import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { DEFAULT_LOCALE, localePathPrefix, SERVED_LOCALES } from '@amcore/shared'
import { expect, test } from '@playwright/test'

const messages = JSON.parse(
  readFileSync(join(__dirname, `../../messages/${DEFAULT_LOCALE}.json`), 'utf8')
)

test('production navigation does not restore the initial route fragment on a fragmentless return', async ({
  page,
}) => {
  const prefix = localePathPrefix(DEFAULT_LOCALE)
  await page.goto(`${prefix}/login#initial`)
  await page.getByRole('link', { name: messages.auth.forgotPassword, exact: true }).click()
  const origin = new URL(page.url()).origin
  await expect(page).toHaveURL(`${origin}${prefix}/forgot-password`)
  await page.getByRole('link', { name: messages.auth.backToLogin, exact: true }).click()
  await expect(page).toHaveURL(`${origin}${prefix}/login`)
  await expect(page.getByRole('button', { name: messages.auth.login, exact: true })).toBeVisible()
  expect(new URL(page.url()).hash).toBe('')
})

test('production navigation preserves fragments and repeated parameters in history', async ({
  page,
}) => {
  const prefix = localePathPrefix(DEFAULT_LOCALE)
  const query = '?tag=a&tag=b'
  await page.goto(`${prefix}/login${query}#initial`)
  const origin = new URL(page.url()).origin
  const login = page.getByRole('button', { name: messages.auth.login, exact: true })
  const assertLogin = async (suffix: string) => {
    await expect(page).toHaveURL(`${origin}${prefix}/login${suffix}`)
    await expect(login).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', DEFAULT_LOCALE)
  }
  await assertLogin(`${query}#initial`)
  await page.waitForFunction(() => window.history.state !== null)
  await page.evaluate(() => window.history.pushState(null, '', '#replacement'))
  await assertLogin(`${query}#replacement`)
  await page.getByRole('link', { name: messages.auth.forgotPassword, exact: true }).click()
  await expect(page).toHaveURL(`${origin}${prefix}/forgot-password`)
  await expect(
    page.getByRole('link', { name: messages.auth.backToLogin, exact: true })
  ).toBeVisible()
  await page.getByRole('link', { name: messages.auth.backToLogin, exact: true }).click()
  await assertLogin('')
  await page.goBack()
  await expect(page).toHaveURL(`${origin}${prefix}/forgot-password`)
  await expect(
    page.getByRole('link', { name: messages.auth.backToLogin, exact: true })
  ).toBeVisible()
  await page.goBack()
  await assertLogin(`${query}#replacement`)
  await page.goBack()
  await assertLogin(`${query}#initial`)
  await page.goForward()
  await assertLogin(`${query}#replacement`)
  await page.goForward()
  await expect(page).toHaveURL(`${origin}${prefix}/forgot-password`)
  await expect(
    page.getByRole('link', { name: messages.auth.backToLogin, exact: true })
  ).toBeVisible()
  await page.goForward()
  await assertLogin('')
})

test('production auth messages and validation match the selected project topology', async ({
  page,
}) => {
  await page.goto(`${localePathPrefix(DEFAULT_LOCALE)}/login`)
  await expect(
    page.getByRole('combobox', { name: messages.locale.label, exact: true })
  ).toHaveCount(SERVED_LOCALES.length > 1 ? 1 : 0)
  await page.getByRole('button', { name: messages.auth.login, exact: true }).click()
  await expect(page.getByText(messages.validation.email, { exact: true })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', DEFAULT_LOCALE)
})
