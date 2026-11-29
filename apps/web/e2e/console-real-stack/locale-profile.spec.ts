import { test } from '@playwright/test'

import { messagesForLocale } from '../shared/product-settings'
import { verifyUrlOnlyLocale } from '../shared/url-only-locale-journey'

test('whole host-Console pending MFA document adds no product profile calls', async ({ page }) => {
  await verifyUrlOnlyLocale(
    page,
    '/mfa',
    (locale) => messagesForLocale(locale).accountMfa.sessionChanged
  )
})
