import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  DEFAULT_LOCALE,
  localizedFrontendUrl,
  productAdminPath,
  SERVED_LOCALES,
} from '@amcore/shared'
import { expect, type Route, test } from '@playwright/test'

import { androidClose, installAndroidCloseProbe } from '../shared/android-close-request'
import { expectNoAxeViolations } from '../shared/axe'
import { closeCredentialPage } from '../shared/credential-artifacts'
import { isProductHome } from '../shared/product-settings'
import { activeTarget } from '../support/managed-target.mjs'
import { prepareAdminOrganization } from '../support/organization-account'
import { preparePasswordAccount } from '../support/password-account'

import {
  ensureAdministrationSession,
  loginViaUi,
  productAdministrationOrigin,
  TEST_PASSWORD,
  uniqueEmail,
} from './helpers'
import { expectConcealedAfterReload } from './key-disclosure'

// Never retain one-time credentials in browser artifacts, including a failed assertion.
test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test.afterEach(({ page }, info) => closeCredentialPage(page, info))
for (const locale of SERVED_LOCALES) {
  test(`own keys ${locale}: create, conceal, explicit loss, unknown result and permanent revocation`, async ({
    page,
    context,
  }) => {
    test.setTimeout(180000)
    if (locale === DEFAULT_LOCALE) await installAndroidCloseProbe(page)
    const target = activeTarget()
    if (locale !== DEFAULT_LOCALE) {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.emulateMedia({ colorScheme: 'dark' })
    }
    const messages = JSON.parse(
      readFileSync(join(target.snapshot, `apps/web/messages/${locale}.json`), 'utf8')
    )
    const t = messages.ownApiKeys
    const email = uniqueEmail('own-keys')
    const userId = await preparePasswordAccount(email, TEST_PASSWORD)
    const organization = prepareAdminOrganization(userId, 'Own key browser proof')
    if (locale === DEFAULT_LOCALE) prepareAdminOrganization(userId, 'Other browser proof')
    await loginViaUi(page, email)
    await page.waitForURL(isProductHome)
    await ensureAdministrationSession(context, email)
    const path = localizedFrontendUrl(
      productAdministrationOrigin(),
      locale,
      productAdminPath('/settings/api-keys')
    )
    const failures: string[] = []
    page.on('pageerror', (error) => failures.push(error.message))
    await page.goto(`${path}?organizationId=${organization.id}`)
    const create = page.getByRole('button', { name: t.create, exact: true })
    await expect(create).toBeEnabled()
    if (locale === DEFAULT_LOCALE)
      await expect(page.locator('a[data-active]')).toHaveAttribute('href', new URL(path).pathname)
    await create.click()
    const dialog = page.locator('[data-slot=dialog-content]')
    async function selectTarget() {
      const picker = dialog.locator('button').filter({ hasText: t.selectOrganization })
      await expect(picker).toBeVisible()
      await picker.click()
      await page
        .locator(`div[aria-label="${t.selectOrganization}"]`)
        .getByRole('option')
        .filter({ hasText: 'Own key browser proof' })
        .click()
    }
    await selectTarget()
    await dialog.getByLabel(t.name, { exact: true }).fill('Browser export')
    if (locale === DEFAULT_LOCALE) {
      const originalUrl = page.url()
      let draftWasSubmitted = false
      page.on('request', (request) => {
        if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/own-api-keys')
          draftWasSubmitted = true
      })
      const name = dialog.getByLabel(t.name, { exact: true })
      const organizationButton = dialog
        .locator('button')
        .filter({ hasText: /Own key browser proof/ })
      const expiry = dialog.locator('[data-slot=select-trigger]')
      await expiry.click()
      await page.getByRole('option', { name: t.expiryOptions['90'], exact: true }).click()
      await organizationButton.click()
      await expect(page.getByRole('option', { name: /Other browser proof/ })).toBeVisible()
      await androidClose(page)
      await expect(page.getByRole('option', { name: /Other browser proof/ })).toBeHidden()
      await expect(name).toHaveValue('Browser export')
      await expect(organizationButton).toBeVisible()
      await expect(expiry).toHaveText(t.expiryOptions['90'])
      await expect(page).toHaveURL(originalUrl)
      await expiry.click()
      await expect(
        page.getByRole('option', { name: t.expiryOptions['7'], exact: true })
      ).toBeVisible()
      await androidClose(page)
      await expect(
        page.getByRole('option', { name: t.expiryOptions['7'], exact: true })
      ).toBeHidden()
      await expect(expiry).toHaveText(t.expiryOptions['90'])
      await expect(name).toHaveValue('Browser export')
      await expect(organizationButton).toBeVisible()
      await expect(page).toHaveURL(originalUrl)
      await organizationButton.click()
      await page.getByRole('option', { name: /Other browser proof/ }).click()
      await expect(page.getByRole('alertdialog')).toContainText(t.switchOrganizationHint)
      await androidClose(page)
      await expect(page.getByRole('alertdialog')).toBeHidden()
      await expect(organizationButton).toBeVisible()
      await expect(expiry).toHaveText(t.expiryOptions['90'])
      await expect(name).toHaveValue('Browser export')
      await expect(page).toHaveURL(originalUrl)
      await androidClose(page)
      await expect(dialog).toBeHidden()
      await expect(page).toHaveURL(originalUrl)
      expect(draftWasSubmitted).toBe(false)
      await create.click()
      await dialog.getByLabel(t.name, { exact: true }).fill('Browser export')
    }
    const submit = dialog.getByRole('button', { name: t.create, exact: true })
    await expect(submit).toBeDisabled()
    await dialog
      .getByRole('checkbox', {
        name: messages.organizationRoles.capabilities.organizationRead.label,
        exact: true,
      })
      .check()
    await expectNoAxeViolations(page)
    const secretInput = dialog.getByRole('textbox', { name: t.secret, exact: true })
    if (locale === DEFAULT_LOCALE) {
      let releaseCreation = () => {}
      const held = new Promise<void>((resolve) => {
        releaseCreation = resolve
      })
      const routeCreation = async (route: Route) => {
        if (route.request().method() === 'POST') await held
        await route.continue()
      }
      const endpoint = '**/api/own-api-keys'
      await page.route(endpoint, routeCreation)
      try {
        await submit.click()
        await expect(dialog.getByText(t.pending, { exact: true })).toBeVisible()
        await androidClose(page)
        await expect(dialog.getByText(t.pending, { exact: true })).toBeVisible()
        await expect(page.getByRole('alertdialog')).toBeHidden()
      } finally {
        releaseCreation()
      }
      await expect(secretInput).toBeVisible()
      await page.unroute(endpoint, routeCreation)
    } else await submit.click()
    await expect
      .poll(async () => (await secretInput.inputValue()).startsWith('amcore_live_'))
      .toBe(true)
    const secret = await secretInput.inputValue()
    expect(secret.startsWith('amcore_live_')).toBe(true)
    // A blurred page omits the value from DOM; a fresh probe restores the transient result.
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect.poll(async () => (await secretInput.inputValue()) === t.secretMask).toBe(true)
    expect(await page.content().then((html) => html.includes(secret))).toBe(false)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(secretInput).toBeVisible()
    if (locale === DEFAULT_LOCALE) {
      const warning = page.getByRole('alertdialog')
      await androidClose(page)
      await expect(warning).toContainText(t.loseDescription)
      await androidClose(page)
      await expect(warning).toBeHidden()
      await expect(secretInput).toBeVisible()
      await androidClose(page, 2)
      await expect(warning).toBeHidden()
      await expect(secretInput).toBeVisible()
    }
    await dialog.getByRole('button', { name: t.close, exact: true }).click()
    const confirmation = page.getByRole('alertdialog')
    await expect(confirmation).toContainText(t.loseDescription)
    await confirmation.getByRole('button', { name: t.cancel, exact: true }).click()
    await expect(secretInput).toBeVisible()
    await dialog.getByRole('button', { name: t.saved, exact: true }).click()
    await expect(dialog).toHaveCount(0)
    const card = page.getByRole('row').filter({ hasText: 'Browser export' })
    await expect(card).toBeVisible()
    expect(await page.content().then((html) => html.includes(secret))).toBe(false)
    // The creation target survives reopening the dialog in the same document.
    await create.click()
    await expect(
      dialog.locator('button').filter({ hasText: /Own key browser proof/ })
    ).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expectConcealedAfterReload(page, 'Browser export', organization.name, secret)
    await card
      .getByRole('button', { name: t.rowActions.replace('{name}', 'Browser export'), exact: true })
      .click()
    await page.getByRole('menuitem', { name: t.revoke, exact: true }).click()
    await confirmation.getByRole('button', { name: t.revoke, exact: true }).click()
    await expect(card.getByText(t.revokedSingle, { exact: true })).toBeVisible()
    expect(
      (
        await fetch(`http://127.0.0.1:${target.ports.api}/api/v1/auth/me`, {
          headers: { authorization: `Bearer ${secret}` },
        })
      ).status
    ).toBe(401)
    // The server commits, but the browser loses its reply. Closing/reopening never resends POST.
    let posts = 0
    await page.route('**/api/own-api-keys', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      posts++
      await route.fetch()
      await route.abort('failed')
    })
    await create.click()
    // Reload discarded the creation target. The list filter cannot select it.
    await selectTarget()
    await dialog.getByLabel(t.name, { exact: true }).fill('Uncertain export')
    await dialog
      .getByRole('checkbox', {
        name: messages.organizationRoles.capabilities.organizationRead.label,
        exact: true,
      })
      .check()
    await submit.click()
    // Preflight verifies the session and organization before dispatching the command.
    await expect.poll(() => posts, { timeout: 15000 }).toBe(1)
    await expect(dialog.getByText(t.unknown, { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: t.close, exact: true }).click()
    await page.getByRole('button', { name: t.openResult, exact: true }).click()
    await expect(dialog.getByText(t.unknown, { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: t.checkList, exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('row').filter({ hasText: 'Uncertain export' })).toBeVisible()
    await page.getByRole('button', { name: t.openResult, exact: true }).first().click()
    await expect(dialog.getByText(t.inspectionOnly, { exact: true })).toBeVisible()
    await dialog.getByRole('checkbox', { name: t.unknownAck, exact: true }).check()
    await dialog.getByRole('button', { name: t.dismissUnknown, exact: true }).click()
    await expect(dialog.getByLabel(t.name, { exact: true })).toHaveValue('')
    expect(posts).toBe(1)
    await expectNoAxeViolations(page)
    expect(failures).toEqual([])
  })
}
