import { PRODUCT_ADMIN_CONFIG, productAdminPath } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { messages, messagesForLocale } from '../shared/product-settings'
import { expectDocumentTitle, verifyUrlOnlyLocale } from '../shared/url-only-locale-journey'
import { saveContextDiagnostics } from '../support/context-read-diagnostics'
import { activeTarget } from '../support/managed-target.mjs'

import { ensureAdministrationSession, signInPreparedAccount, uniqueEmail } from './helpers'

const staffOrigin = () => {
  if (PRODUCT_ADMIN_CONFIG.mode === 'path') return ''
  const origin = activeTarget().origins.staff
  if (!origin) throw new Error('Expected the configured product admin host')
  return origin
}

for (const [scope, path] of [
  ['site', '/mfa'],
  ['staff', productAdminPath('/mfa')],
]) {
  const hostLabel = scope === 'staff' && PRODUCT_ADMIN_CONFIG.mode === 'host' ? ' (staff)' : ''
  test(`whole pending MFA document adds no product profile calls: ${path}${hostLabel}`, async ({
    page,
  }) => {
    await verifyUrlOnlyLocale(
      page,
      path,
      (locale) => messagesForLocale(locale).accountMfa.sessionChanged,
      scope === 'staff' ? staffOrigin() : ''
    )
  })
}

test('standalone product-admin denied document adds no product profile calls', async ({ page }) => {
  const email = uniqueEmail('locale-denied')
  await signInPreparedAccount(page, email)
  await ensureAdministrationSession(page.context(), email)
  const denied = await page.context().newPage()
  try {
    await verifyUrlOnlyLocale(
      denied,
      productAdminPath('/organizations/not-a-valid-id'),
      (locale) => messagesForLocale(locale).productAdmin.unavailableTitle,
      staffOrigin()
    )
  } finally {
    await denied.close()
  }
})

// Controlled document-state simulation, separate from the real Next journeys above.
test('title readiness waits for delayed empty and stale metadata', async ({ page }) => {
  const evidence: Array<{
    initial: string
    completedBeforeRelease: boolean
    completedAfterRelease: boolean
  }> = []
  try {
    await page.setContent('<!doctype html><html><head></head><body></body></html>')
    await page.evaluate((title) => {
      document.title = title
    }, messages.meta.title)
    await expectDocumentTitle(page, messages.meta.title)
    for (const initial of ['', 'stale-metadata']) {
      await page.evaluate((title) => {
        document.title = title
      }, initial)
      let completed = false
      const waiting = expectDocumentTitle(page, messages.meta.title).then(() => {
        completed = true
      })
      void waiting.catch(() => undefined)
      await expect(page).not.toHaveTitle(messages.meta.title)
      expect(completed).toBe(false)
      const before = completed
      await page.evaluate((title) => {
        document.title = title
      }, messages.meta.title)
      await waiting
      expect(completed).toBe(true)
      evidence.push({
        initial: initial ? 'stale' : 'empty',
        completedBeforeRelease: before,
        completedAfterRelease: completed,
      })
    }
  } finally {
    await saveContextDiagnostics(test.info(), 'locale-metadata', {
      controlledTitleCompletion: evidence,
    })
  }
})
