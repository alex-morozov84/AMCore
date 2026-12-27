import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { createInvitationOperationId, SERVED_LOCALES } from '@amcore/shared'
import { expect, type Route, test } from '@playwright/test'

import { activeTarget } from '../support/managed-target.mjs'
import { resetBrowserProbeDomainBudget } from '../support/mfa-domain-fixture.mjs'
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
import { organizationUi } from './organization-context.helpers'

for (const locale of SERVED_LOCALES)
  test(`manager ${locale}: primary faults, dirty generation, unknown recovery and completed late response after session denial`, async ({
    page,
    context,
  }) => {
    test.setTimeout(180000)
    const target = activeTarget()
    const ownerEmail = uniqueEmail('manager-fault-owner')
    expect((await signInPreparedBrowserAccount(context.request, ownerEmail)).status()).toBe(200)
    const login = await directApi('auth/login', { email: ownerEmail, password: TEST_PASSWORD })
    const org = prepareAdminOrganization(login.user.id, 'Manager fault proof')
    const t = JSON.parse(
      readFileSync(join(target.snapshot, `apps/web/messages/${locale}.json`), 'utf8')
    ).organizationInvitations
    const email = uniqueEmail('manager-dirty')
    await ensureAdministrationSession(context, ownerEmail)
    await page.goto(organizationUi(locale).url(`/${org.id}/invites`))
    const invite = page.getByRole('button', { name: t.invite, exact: true, includeHidden: true })
    await expect(invite).toBeEnabled()
    await invite.click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: t.email, exact: true }).fill(email)
    await dialog.getByRole('button', { name: t.invite, exact: true }).click()
    await expect(dialog).toHaveCount(0)
    const actionName = (action: string) =>
      t.actionFor.replace('{action}', action).replace('{email}', email)
    const row = page.getByRole('row').filter({ hasText: email })
    const menu = row.getByRole('button', { name: actionName(t.actions), exact: true })
    await menu.click()
    await page.getByRole('menuitem', { name: actionName(t.replace), exact: true }).click()
    await dialog.getByRole('checkbox', { name: 'VIEWER', exact: true }).check()
    async function advanceGeneration() {
      const list = await directApi(
        `organizations/${org.id}/invites?status=pending`,
        undefined,
        login.accessToken
      )
      const stored = list.data.find((item: { email: string }) => item.email === email)
      const changed = await fetch(
        `http://127.0.0.1:${target.ports.api}/api/v1/organizations/${org.id}/invites/${stored.id}/reissue`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${login.accessToken}`,
            'content-type': 'application/json',
            'x-invitation-operation-id': createInvitationOperationId(),
          },
          body: JSON.stringify({ mode: 'repeat', expectedGeneration: stored.generation }),
        }
      )
      expect(changed.status).toBe(202)
    }
    const primaryRoute = (url: URL) => url.pathname.endsWith(`/organizations/${org.id}/invites`)
    let failList = true
    let release!: () => void
    let held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(primaryRoute, async (route) => {
      if (route.request().method() !== 'GET' || !failList) return route.continue()
      await held
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ errorCode: 'SERVICE_UNAVAILABLE' }),
      })
    })
    // Fresh cache survives focus. A rejected stale command refreshes its dependencies.
    await advanceGeneration()
    const firstRead = page.waitForRequest(
      (request) => request.method() === 'GET' && primaryRoute(new URL(request.url()))
    )
    const replacementConflict = page.waitForResponse(
      (response) => response.url().endsWith('/reissue') && response.request().method() === 'POST',
      { timeout: 15_000 }
    )
    await dialog.getByRole('checkbox', { name: t.reissueConfirmation, exact: true }).check()
    await dialog.getByRole('button', { name: t.resend, exact: true }).click()
    const replacementResponse = await replacementConflict
    expect(replacementResponse.status()).toBe(409)
    expect(await replacementResponse.json()).toMatchObject({
      errorCode: 'INVITE_GENERATION_CONFLICT',
    })
    await firstRead
    await expect(invite).toBeDisabled()
    await expect(dialog.getByRole('button', { name: t.resend, exact: true })).toBeDisabled()
    const unavailable = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname.endsWith(`/organizations/${org.id}/invites`) && r.status() === 503
    )
    release()
    await unavailable
    await expect(page.locator('[data-slot="alert"]').first()).toBeVisible()
    await expect(invite).toBeDisabled()
    await expect(page.getByRole('row').filter({ hasText: email })).toHaveCount(0)
    resetBrowserProbeDomainBudget()
    failList = false
    // Error-latched reads recover explicitly; the form keeps its original draft.
    await dialog.getByRole('button', { name: t.reviewCurrent, exact: true }).click()
    await expect(dialog.getByRole('checkbox', { name: 'VIEWER', exact: true })).toBeChecked()
    await expect(dialog.getByText(t.generationChanged, { exact: true })).toBeVisible()
    await expect(dialog.getByRole('checkbox', { name: 'VIEWER', exact: true })).toBeChecked()
    await expect(dialog.getByRole('button', { name: t.resend, exact: true })).toBeDisabled()
    await dialog.getByRole('button', { name: t.reviewCurrent, exact: true }).click()
    await dialog.getByRole('checkbox', { name: t.reissueConfirmation, exact: true }).check()
    await dialog.getByRole('button', { name: t.cancel, exact: true }).click()
    await expect(menu).toBeFocused()
    // Confirmation closes on submit; a refused stale revoke still refreshes the primary list.
    await menu.click()
    await page.getByRole('menuitem', { name: actionName(t.revoke), exact: true }).click()
    failList = true
    held = new Promise<void>((resolve) => {
      release = resolve
    })
    await advanceGeneration()
    const secondRead = page.waitForRequest(
      (request) => request.method() === 'GET' && primaryRoute(new URL(request.url()))
    )
    const revokeConflict = page.waitForResponse(
      (response) =>
        response.request().method() === 'DELETE' &&
        new URL(response.url()).pathname.includes(`/organizations/${org.id}/invites/`),
      { timeout: 15_000 }
    )
    await page.getByRole('alertdialog').getByRole('button', { name: t.revoke, exact: true }).click()
    const revokeResponse = await revokeConflict
    expect(revokeResponse.status()).toBe(409)
    expect(await revokeResponse.json()).toMatchObject({
      errorCode: 'INVITE_GENERATION_CONFLICT',
    })
    await secondRead
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(invite).toBeDisabled()
    release()
    await expect(page.locator('[data-slot="alert"]').first()).toBeVisible()
    await expect(invite).toBeDisabled()
    await expect(row).toHaveCount(0)
    resetBrowserProbeDomainBudget()
    failList = false
    await page.getByRole('button', { name: t.reviewCurrent, exact: true }).click()
    await expect(row).toBeVisible()
    // A roles-only outage cannot hide the primary list or disable independent revoke.
    await page.route('**/invites/role-choices?*', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ errorCode: 'SERVICE_UNAVAILABLE' }),
      })
    )
    await invite.click()
    await dialog.getByRole('textbox', { name: t.roleSearch, exact: true }).fill('VIEWER')
    await expect(dialog.locator('[data-slot="alert"]')).toBeVisible()
    await expect(dialog.getByRole('button', { name: t.invite, exact: true })).toBeDisabled()
    await dialog.getByRole('button', { name: t.cancel, exact: true }).click()
    await expect(menu).toBeEnabled()
    await page.unroute('**/invites/role-choices?*')
    resetBrowserProbeDomainBudget()
    // A committed command with lost browser response is recovered by receipt, not a fresh send.
    let sends = 0
    const lose = async (route: Route) => {
      if (route.request().method() !== 'POST') return route.continue()
      sends++
      expect((await route.fetch()).status()).toBe(202)
      await route.abort('failed')
    }
    await page.route(primaryRoute, lose)
    await invite.click()
    await dialog
      .getByRole('textbox', { name: t.email, exact: true })
      .fill(uniqueEmail('manager-unknown'))
    await dialog.getByRole('button', { name: t.invite, exact: true }).click()
    await expect(page.getByText(t.unknownOutcome, { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: t.cancel, exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await page
      .getByRole('region', { name: t.title, exact: true })
      .getByRole('button', { name: t.recover, exact: true })
      .click()
    await expect(invite).toBeEnabled()
    expect(sends).toBe(1)
    await page.unroute(primaryRoute, lose)
    // Delay a real successful acknowledgment until another login has retired this context.
    let finish!: () => void
    const late = new Promise<void>((resolve) => {
      finish = resolve
    })
    let committed!: () => void
    const commit = new Promise<void>((resolve) => {
      committed = resolve
    })
    const lateEmail = uniqueEmail('manager-late')
    const latePost = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        primaryRoute(new URL(request.url())) &&
        request.postDataJSON()?.email === lateEmail
    )
    await page.route(primaryRoute, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      const response = await route.fetch()
      expect(response.status()).toBe(202)
      committed()
      await late
      await route.fulfill({ response })
    })
    await invite.click()
    await dialog.getByRole('textbox', { name: t.email, exact: true }).fill(lateEmail)
    await dialog.getByRole('button', { name: t.invite, exact: true }).click()
    await commit
    const heldRequest = await latePost
    const browserResponse = heldRequest.response()
    const replacement = uniqueEmail('replacement-session')
    await logoutViaApi(context.request, target.origins.product)
    expect((await signInPreparedBrowserAccount(context.request, replacement)).status()).toBe(200)
    const staffOrigin = productAdministrationOrigin()
    if (staffOrigin !== target.origins.product) {
      await logoutViaApi(context.request, staffOrigin, '/api/product-admin/auth/logout')
      prepareStaffAccess(replacement)
      const replaced = await browserCredentialRequest(
        context.request,
        '/api/product-admin/auth/login',
        {
          headers: { origin: staffOrigin },
          data: { email: replacement, password: TEST_PASSWORD },
        }
      )
      expect(replaced.status()).toBe(200)
    }
    const current = await context.request.get(new URL('/api/auth/me', staffOrigin).href)
    expect(current.status()).toBe(200)
    expect((await current.json()).user.email).toBe(replacement)
    const binding = current.headers()['x-amcore-context-session']
    expect(binding).toBeTruthy()
    expect(binding === heldRequest.headers()['x-amcore-context-session']).toBe(false)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText(t.denied, { exact: true })).toBeVisible()
    finish()
    const response = await browserResponse
    expect(response).not.toBeNull()
    expect(response!.status()).toBe(202)
    expect(await response!.finished()).toBeNull()
    expect(await response!.json()).toEqual({
      binding: heldRequest.headers()['x-amcore-context-session'],
      data: { status: 'invited' },
    })
    // Transport/body completion does not certify the hidden manager continuation.
    await expect(page.getByText(t.denied, { exact: true })).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('row').filter({ hasText: email })).toHaveCount(0)
    await expect(page.getByRole('row').filter({ hasText: lateEmail })).toHaveCount(0)
    await expect(invite).toBeDisabled()
  })
