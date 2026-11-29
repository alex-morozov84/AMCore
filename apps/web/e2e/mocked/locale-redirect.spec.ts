import { DEFAULT_LOCALE, SERVED_LOCALES } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { productPath } from '../shared/product-settings'

const alternate = SERVED_LOCALES.find((locale) => locale !== DEFAULT_LOCALE) ?? DEFAULT_LOCALE
const unsupported = ['ja-JP', 'ar-EG', 'sv-SE'].find(
  (preference) => !SERVED_LOCALES.some((locale) => locale === new Intl.Locale(preference).language)
)

for (const { browserLocale, expected, stableId } of [
  {
    browserLocale: DEFAULT_LOCALE,
    expected: DEFAULT_LOCALE,
    stableId: 'locale-redirect-default-regional',
  },
  { browserLocale: alternate, expected: alternate, stableId: 'locale-redirect-alternate-regional' },
  ...(unsupported
    ? [
        {
          browserLocale: unsupported,
          expected: DEFAULT_LOCALE,
          stableId: 'locale-redirect-unsupported',
        },
      ]
    : []),
]) {
  const regional = new Intl.Locale(browserLocale).maximize()
  const preference = regional.region ? `${regional.language}-${regional.region}` : regional.baseName
  test.describe(`browser language ${preference} (${stableId})`, () => {
    test.use({ locale: preference })
    test(
      'redirects the root to the negotiated sign-in page',
      { annotation: { type: 'case-id', description: stableId } },
      async ({ page }) => {
        await page.goto('/')
        await expect(page).toHaveURL(productPath('/login', expected))
        await expect(page.locator('html')).toHaveAttribute('lang', expected)
      }
    )
  })
}
