import { expect, test } from '@playwright/test'

import { expectNoAxeViolations } from '../shared/axe'
import { isProductHome, messages, productPath } from '../shared/product-settings'
import { ordinaryAccount } from '../support/product-expectations'

import { loginViaUi, signInPreparedAccount, uniqueEmail } from './helpers'
import { holdSessionRefetch, waitForSessionTransitions } from './sessions-readability'

test.use({ timezoneId: 'Europe/Moscow' })
for (const theme of ['light', 'dark']) {
  test(`Settings retained refetch rows: ${theme}`, async ({ page, browser }) => {
    await page.addInitScript((value) => localStorage.setItem('amcore-theme', value), theme)
    const email = uniqueEmail('contrast-settings')
    await signInPreparedAccount(page, email, ordinaryAccount)
    await expect(page).toHaveURL(isProductHome)
    const other = await browser.newContext()
    try {
      const otherPage = await other.newPage()
      await loginViaUi(otherPage, email)
      await expect(otherPage).toHaveURL(isProductHome)
      await page.goto(productPath('/settings/sessions'))
      const wrapper = page.locator('[aria-busy]')
      const rows = page.getByRole('table').locator('tbody tr')
      await expect(rows).toHaveCount(2)
      if (theme === 'light') {
        const second = await page.context().newPage()
        await second.goto(productPath('/settings/sessions'))
        const time = page.locator('tbody tr').first().locator('td').nth(2)
        const stamp = await time.innerText()
        await expect(second.locator('tbody tr').first().locator('td').nth(2)).toHaveText(stamp)
        await page.getByLabel(messages.account.menuLabel).click()
        const options = page.getByRole('menuitemradio')
        await expect(options.first()).toHaveAttribute('aria-checked', 'true')
        await options.last().click()
        await expect(options.last()).toHaveAttribute('aria-checked', 'true')
        await expect(time).not.toHaveText(stamp)
        await expect(time).not.toContainText('UTC')
        await page.keyboard.press('Escape')
        await second.bringToFront()
        await expect(second.locator('tbody tr').first().locator('td').nth(2)).toHaveText(
          await time.innerText()
        )
        await second.close()
        await page.reload()
        await page.getByLabel(messages.account.menuLabel).click()
        await expect(options.last()).toHaveAttribute('aria-checked', 'true')
        await page.keyboard.press('Escape')
      }
      await expect(
        page.locator('tbody').getByText(messages.sessions.current, { exact: true })
      ).toBeVisible()
      await expect(wrapper).toHaveAttribute('aria-busy', 'false')
      await waitForSessionTransitions(wrapper)
      const retained = await wrapper.innerText()
      const held = await holdSessionRefetch(page, '**/api/auth/sessions?*')
      try {
        await page.getByRole('button', { name: messages.sessions.actions, exact: true }).click()
        await page.getByRole('menuitem', { name: messages.sessions.revoke, exact: true }).click()
        await expect.poll(() => held.captured).toBe(1)
        await expect(wrapper).toHaveAttribute('aria-busy', 'true')
        await expect(rows).toHaveCount(2)
        await expect(wrapper).toHaveText(retained, { useInnerText: true })
        await expect(
          page.locator('tbody').getByText(messages.sessions.current, { exact: true })
        ).toBeVisible()
        expect(held.released).toBe(false)
        await expectNoAxeViolations(page, { allowBusy: true })
        expect(held.released).toBe(false)
        held.release()
        await expect(wrapper).toHaveAttribute('aria-busy', 'false')
        await expect(rows).toHaveCount(1)
        await expect(
          page.locator('tbody').getByText(messages.sessions.current, { exact: true })
        ).toBeVisible()
        const persisted = await page.request.get('/api/auth/sessions?page=1&limit=20')
        expect(persisted.ok()).toBe(true)
        expect((await persisted.json()).total).toBe(1)
        await waitForSessionTransitions(wrapper)
        await expectNoAxeViolations(page)
      } finally {
        await held.dispose()
      }
    } finally {
      await other.close()
    }
  })
}
