import { emailMessages } from './messages'

/**
 * i18n parity guard (EQS-08).
 *
 * FormatJS renders a missing message id as the literal id string (non-fatal, by
 * design — see the render-robustness integration test). The real risk is a key
 * that exists in one locale but not the other: it would silently ship an
 * untranslated `someKey.id` in the missing locale. This test enforces that all
 * catalogues expose exactly the same set of message ids.
 */
describe('emailMessages i18n parity', () => {
  const sourceKeys = Object.keys(emailMessages.en).sort()

  it.each(Object.entries(emailMessages))(
    '%s has the source catalogue keys',
    (_locale, messages) => {
      expect(Object.keys(messages).sort()).toEqual(sourceKeys)
    }
  )

  it('has no empty message values in any locale', () => {
    const empties: string[] = []
    for (const [locale, messages] of Object.entries(emailMessages)) {
      for (const [id, value] of Object.entries(messages)) {
        if (typeof value !== 'string' || value.trim() === '') empties.push(`${locale}.${id}`)
      }
    }
    expect(empties).toEqual([])
  })

  /**
   * CLDR plural categories each locale must supply whenever a message uses an
   * ICU `plural` argument. Russian needs `few` and `many`; supplying only
   * `one`/`other` still renders — with the wrong grammar for counts like 2 or
   * 5 — and stays invisible while testing in English. That silent-but-wrong
   * failure mode is why this is a test rather than a review note.
   */
  it('supplies every required plural category in each locale', () => {
    const offenders: string[] = []

    for (const [locale, messages] of Object.entries(emailMessages)) {
      const required = new Intl.PluralRules(locale).resolvedOptions().pluralCategories

      for (const [id, value] of Object.entries(messages)) {
        if (!/\{[^}]*,\s*plural\s*,/.test(value)) continue
        for (const category of required) {
          if (!new RegExp(`\\b${category}\\s*\\{`).test(value)) {
            offenders.push(`${locale}.${id} is missing "${category}"`)
          }
        }
      }
    }

    expect(offenders).toEqual([])
  })

  it('actually has pluralized messages to check', () => {
    // Guards the guard: the check above passes vacuously if no message uses a
    // plural, which would hide a regression that stripped them.
    const pluralized = Object.values(emailMessages.en).filter((value) =>
      /\{[^}]*,\s*plural\s*,/.test(value)
    )
    expect(pluralized.length).toBeGreaterThanOrEqual(3)
  })
})
