import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { LOCALE_CATALOGUES, SERVED_LOCALES } from '@amcore/shared'
import { describe, expect, it } from 'vitest'

import { messagesForLocale } from '../../e2e/shared/product-settings'
import en from '../../messages/en.json'

import { routing } from './routing'

type Catalogue = Record<string, unknown>

const catalogues = Object.fromEntries(
  LOCALE_CATALOGUES.map((locale) => [locale, messagesForLocale(locale)])
)

/** Flatten to dotted leaf paths, e.g. `auth.login`. */
function leafPaths(value: unknown, prefix = ''): string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return [prefix]
  }
  return Object.entries(value as Catalogue).flatMap(([key, child]) =>
    leafPaths(child, prefix ? `${prefix}.${key}` : key)
  )
}

function leafEntries(value: unknown, prefix = ''): Array<[string, unknown]> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return [[prefix, value]]
  }
  return Object.entries(value as Catalogue).flatMap(([key, child]) =>
    leafEntries(child, prefix ? `${prefix}.${key}` : key)
  )
}

describe('message catalogues', () => {
  it('matches the registered catalogue files in both directions', () => {
    const files = readdirSync(join(__dirname, '../../messages')).filter((file) =>
      file.endsWith('.json')
    )
    expect(files.sort()).toEqual(LOCALE_CATALOGUES.map((locale) => `${locale}.json`).sort())
  })

  it('routing is derived from the shared locale contract', () => {
    expect([...routing.locales].sort()).toEqual([...SERVED_LOCALES].sort())
    expect(SERVED_LOCALES).toContain(routing.defaultLocale)
  })

  const basePaths = leafPaths(en).sort()

  it.each(LOCALE_CATALOGUES.filter((locale) => locale !== 'en'))(
    '%s has exactly the same keys as the en source catalogue',
    (locale) => {
      const paths = leafPaths(catalogues[locale]).sort()

      // Reported as two explicit sets rather than a bare deep-equal, so a
      // failure names the offending keys instead of dumping both catalogues.
      const missing = basePaths.filter((path) => !paths.includes(path))
      const extra = paths.filter((path) => !basePaths.includes(path))

      expect({ missing, extra }).toEqual({ missing: [], extra: [] })
    }
  )

  it.each(LOCALE_CATALOGUES)('%s has no empty message values', (locale) => {
    const empty = leafEntries(catalogues[locale])
      .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
      .map(([path]) => path)

    expect(empty).toEqual([])
  })

  // next-intl reads "." in a key as nesting and reports INVALID_KEY on every render.
  // Data codes such as audit actions use "_" in their keys instead.
  it.each(LOCALE_CATALOGUES)('%s has no "." inside a message key', (locale) => {
    const dotted: string[] = []
    const walk = (value: unknown, prefix: string) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return
      for (const [key, child] of Object.entries(value as Catalogue)) {
        if (key.includes('.')) dotted.push(`${prefix}${key}`)
        walk(child, `${prefix}${key}/`)
      }
    }
    walk(catalogues[locale], '')
    expect(dotted).toEqual([])
  })

  it.each(LOCALE_CATALOGUES)('%s supplies every required plural category', (locale) => {
    const required = new Intl.PluralRules(locale).resolvedOptions().pluralCategories

    const offenders = leafEntries(catalogues[locale])
      .filter(([, value]) => typeof value === 'string' && /\{[^}]*,\s*plural\s*,/.test(value))
      .filter(([, value]) => !required.every((category) => (value as string).includes(category)))
      .map(([path]) => path)

    expect(offenders).toEqual([])
  })
})
