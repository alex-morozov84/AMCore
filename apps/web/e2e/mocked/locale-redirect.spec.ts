import { DEFAULT_LOCALE, SERVED_LOCALES } from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { productPath } from '../shared/product-settings'

const regional = new Intl.Locale(
  SERVED_LOCALES.find((locale) => locale !== DEFAULT_LOCALE) ?? DEFAULT_LOCALE
).maximize()
const unsupported = ['ja-JP', 'ar-EG', 'sv-SE'].find(
  (preference) => !SERVED_LOCALES.some((locale) => locale === new Intl.Locale(preference).language)
)

for (const { preference, expected } of [
  {
    preference: regional.region ? `${regional.language}-${regional.region}` : regional.baseName,
    expected: regional.language,
  },
  ...(unsupported ? [{ preference: unsupported, expected: DEFAULT_LOCALE }] : []),
]) {
  test.describe(`browser language ${preference}`, () => {
    test.use({ locale: preference })
    test('redirects the root to the negotiated sign-in page', async ({ page }) => {
      const locale = SERVED_LOCALES.find((served) => served === expected) ?? DEFAULT_LOCALE
      await page.goto('/')
      await expect(page).toHaveURL(productPath('/login', locale))
      await expect(page.locator('html')).toHaveAttribute('lang', locale)
    })
  })
}
