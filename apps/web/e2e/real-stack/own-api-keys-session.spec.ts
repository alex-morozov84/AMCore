import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { DEFAULT_LOCALE, productAdminPath } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { closeCredentialPage } from '../shared/credential-artifacts'
import { productPath } from '../shared/product-settings'
import { activeTarget } from '../support/managed-target.mjs'
import { prepareAdminOrganization } from '../support/organization-account'
import { prepareStaffAccess } from '../support/product-expectations'

import { directApi } from './credential-containment.helpers'
import {
  browserCredentialRequest,
  ensureAdministrationSession,
  logoutViaApi,
  productAdministrationOrigin,
  signInPreparedBrowserAccount,
  TEST_PASSWORD,
  uniqueEmail,
} from './helpers'
import { expectSecretAbsent } from './key-disclosure'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test.afterEach(({ page }, info) => closeCredentialPage(page, info))
for (const change of ['same-user-login', 'other-user-login'] as const) {
  test(`own keys: delayed 201 cannot reveal after ${change}`, async ({ page, context }) => {
    test.setTimeout(120000)
    const target = activeTarget()
    const messages = JSON.parse(
      readFileSync(join(target.snapshot, `apps/web/messages/${DEFAULT_LOCALE}.json`), 'utf8')
    )
    const t = messages.ownApiKeys
    const email = uniqueEmail('own-key-session')
    const auth = {
      headers: { origin: target.origins.product },
      data: { email, password: TEST_PASSWORD },
    }
    expect((await signInPreparedBrowserAccount(context.request, email)).status()).toBe(200)
    const login = await directApi('auth/login', auth.data)
    const organization = prepareAdminOrganization(login.user.id, 'Session boundary proof')
    const adminOrigin = productAdministrationOrigin()
    await ensureAdministrationSession(context, email)
    const path = new URL(productPath(productAdminPath('/settings/api-keys')), adminOrigin).href
    await page.goto(`${path}?organizationId=${organization.id}`)
    await page.getByRole('button', { name: t.create, exact: true }).click()
    const dialog = page.locator('[data-slot=dialog-content]')
    await dialog.locator('button').filter({ hasText: t.selectOrganization }).click()
    await page
      .locator(`div[aria-label="${t.selectOrganization}"]`)
      .getByRole('option')
      .filter({ hasText: 'Session boundary proof' })
      .click()
    await dialog.getByLabel(t.name, { exact: true }).fill('Old session export')
    await dialog
      .getByRole('checkbox', {
        name: messages.organizationRoles.capabilities.organizationRead.label,
        exact: true,
      })
      .check()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let committed!: () => void
    const ready = new Promise<void>((resolve) => {
      committed = resolve
    })
    const profileUrl = new URL('/api/auth/me', adminOrigin).href
    const oldBinding = (await context.request.get(profileUrl)).headers()['x-amcore-context-session']
    expect(oldBinding).toBeTruthy()
    const delivered = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.url() === new URL('/api/own-api-keys', adminOrigin).href
    )
    await page.route('**/api/own-api-keys', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      const response = await route.fetch()
      expect(response.status()).toBe(201)
      committed()
      await gate
      await route.fulfill({ response })
    })
    await dialog.getByRole('button', { name: t.create, exact: true }).click()
    await ready
    const separate = adminOrigin !== target.origins.product
    const replacement = change === 'same-user-login' ? email : uniqueEmail('new-owner')
    if (change === 'other-user-login') {
      await logoutViaApi(context.request, target.origins.product)
      const prepared = await signInPreparedBrowserAccount(context.request, replacement)
      expect(prepared.status()).toBe(200)
      if (separate) prepareStaffAccess(replacement)
    }
    if (separate || change === 'same-user-login') {
      await logoutViaApi(
        context.request,
        adminOrigin,
        separate ? '/api/product-admin/auth/logout' : '/api/auth/logout'
      )
      const loginPath = separate ? '/api/product-admin/auth/login' : '/api/auth/login'
      const replaced = await browserCredentialRequest(context.request, loginPath, {
        headers: { origin: adminOrigin },
        data: { ...auth.data, email: replacement },
      })
      expect(replaced.status()).toBe(200)
    }
    const identity = await context.request.get(profileUrl)
    expect(identity.status()).toBe(200)
    expect((await identity.json()).user.email).toBe(replacement)
    const binding = identity.headers()['x-amcore-context-session']
    expect(binding).toBeTruthy()
    expect(binding === oldBinding).toBe(false)
    release()
    const response = await delivered
    expect(response.status()).toBe(201)
    expect(await response.finished()).toBeNull()
    const { binding: issuedFor, data } = await response.json()
    expect(issuedFor === oldBinding).toBe(true)
    expect(typeof data?.key === 'string' && data.key.startsWith('amcore_live_')).toBe(true)
    await expect(page.getByText(t.sessionChanged, { exact: true })).toBeVisible()
    await expectSecretAbsent(page, data.key)
    expect(
      await page
        .locator('input')
        .evaluateAll((inputs) =>
          inputs.some(
            (input) => input instanceof HTMLInputElement && input.value.startsWith('amcore_live_')
          )
        )
    ).toBe(false)
    await expect(page.getByRole('textbox', { name: t.secret, exact: true })).toHaveCount(0)
    await expect(page.getByText('Old session export', { exact: true })).toHaveCount(0)
  })
}
