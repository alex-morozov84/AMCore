import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { DEFAULT_LOCALE } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { expectNoAxeViolations } from '../shared/axe'
import { activeTarget } from '../support/managed-target.mjs'
import { prepareAdminOrganization } from '../support/organization-account'

import { directApi } from './credential-containment.helpers'
import {
  ensureAdministrationSession,
  signInPreparedBrowserAccount,
  TEST_PASSWORD,
  uniqueEmail,
} from './helpers'
import { organizationUi } from './organization-context.helpers'

// Uses only an isolated managed stand and newly created accounts.
test('manager presentation: themes, reduced motion, CSS zoom and keyboard dismissal', async ({
  page,
  context,
}) => {
  const target = activeTarget()
  const c = JSON.parse(
    readFileSync(join(target.snapshot, `apps/web/messages/${DEFAULT_LOCALE}.json`), 'utf8')
  )
  const t = c.organizationInvitations
  const email = uniqueEmail('presentation-owner')
  expect((await signInPreparedBrowserAccount(context.request, email)).status()).toBe(200)
  const login = await directApi('auth/login', { email, password: TEST_PASSWORD })
  const org = prepareAdminOrganization(login.user.id, 'Presentation proof')
  await ensureAdministrationSession(context, email)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const theme of ['light', 'dark'] as const) {
    await page.addInitScript((value) => localStorage.setItem('amcore-theme', value), theme)
    await page.goto(organizationUi().url(`/${org.id}/invites`))
    await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark).*$/)
    const trigger = page.getByRole('button', { name: t.invite, exact: true })
    await expect(trigger).toBeEnabled()
    await trigger.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('textbox', { name: t.email, exact: true })).toBeVisible()
    await expect(dialog.getByRole('checkbox', { name: 'MEMBER', exact: true })).toBeChecked()
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== 'running')
    )
    await expectNoAxeViolations(page)
    await page.evaluate(() => {
      document.documentElement.style.zoom = '2'
    })
    await expect(dialog.getByRole('textbox', { name: t.email, exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: t.invite, exact: true })).toBeVisible()
    expect(
      await dialog.evaluate((el) => el.getBoundingClientRect().width <= window.innerWidth)
    ).toBe(true)
    await expectNoAxeViolations(page)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await page.evaluate(() => {
      document.documentElement.style.zoom = '1'
    })
  }
})
