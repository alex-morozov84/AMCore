import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { LOCALE_CATALOGUES, SERVED_LOCALES } from '@amcore/shared'
import { describe, expect, it } from 'vitest'

import { messagesForLocale } from '../../e2e/shared/product-settings'

import { combineMessages } from './catalogue'
import { routing } from './routing'

type Catalogue = Record<string, unknown>

const catalogues = Object.fromEntries(
  LOCALE_CATALOGUES.map((locale) => [locale, messagesForLocale(locale)])
)

/** Flatten to dotted paths and their values, e.g. `auth.login`. */
function leafEntries(value: unknown, prefix = ''): Array<[string, unknown]> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return [[prefix, value]]
  }
  return Object.entries(value as Catalogue).flatMap(([key, child]) =>
    leafEntries(child, prefix ? `${prefix}.${key}` : key)
  )
}

const layers = ['../../messages', '../../messages/product']
function source(layer: string, locale: string): Catalogue {
  return JSON.parse(readFileSync(join(__dirname, layer, `${locale}.json`), 'utf8'))
}

describe.each(layers)('source catalogues in %s', (layer) => {
  it('matches the registered catalogue files in both directions', () => {
    const files = readdirSync(join(__dirname, layer)).filter((file) => file.endsWith('.json'))
    expect(files.sort()).toEqual(LOCALE_CATALOGUES.map((locale) => `${locale}.json`).sort())
  })

  const pathsFor = (locale: string) =>
    leafEntries(source(layer, locale))
      .map(([key]) => key)
      .sort()
  const basePaths = pathsFor('en')

  it.each(LOCALE_CATALOGUES.filter((locale) => locale !== 'en'))(
    '%s has exactly the same keys as the en source catalogue',
    (locale) => {
      const paths = pathsFor(locale)

      // Reported as two explicit sets rather than a bare deep-equal, so a
      // failure names the offending keys instead of dumping both catalogues.
      const missing = basePaths.filter((path) => !paths.includes(path))
      const extra = paths.filter((path) => !basePaths.includes(path))

      expect({ missing, extra }).toEqual({ missing: [], extra: [] })
    }
  )
})

describe('message catalogues', () => {
  it('routing is derived from the shared locale contract', () => {
    expect([...routing.locales].sort()).toEqual([...SERVED_LOCALES].sort())
    expect(SERVED_LOCALES).toContain(routing.defaultLocale)
  })

  it.each(LOCALE_CATALOGUES)('%s retains every source value under its original path', (locale) => {
    const expected = layers.flatMap((layer) => leafEntries(source(layer, locale)))
    const actual = leafEntries(catalogues[locale])
    expect(actual).toHaveLength(expected.length)
    expect(Object.fromEntries(actual)).toEqual(Object.fromEntries(expected))
  })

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

describe('product messages', () => {
  it.each([
    'null',
    '[]',
    '"root"',
    '{"a":1}',
    '{"a":null}',
    '{"a":[]}',
    '{"":"empty"}',
    '{"a.b":"dotted"}',
    '{"__proto__":{}}',
    '{"a":{"constructor":{}}}',
    '{"prototype":{}}',
  ])('rejects invalid input in either layer: %s', (json) => {
    const invalid = JSON.parse(json)
    expect(() => combineMessages({}, invalid)).toThrow('Invalid message')
    expect(() => combineMessages(invalid, {})).toThrow('Invalid message')
  })

  it('adds groups and siblings without changing either source', () => {
    const core = { account: { title: 'Account' } }
    const product = { account: { hint: 'Hint' }, orders: { title: 'Orders' } }
    expect(combineMessages(core, {})).toEqual(core)
    expect(combineMessages(core, product)).toEqual({
      account: { title: 'Account', hint: 'Hint' },
      orders: { title: 'Orders' },
    })
    expect(core.account).toEqual({ title: 'Account' })
    expect(product.account).toEqual({ hint: 'Hint' })
  })

  it.each(['same', 'other', { nested: 'text' }])('rejects a shadowed leaf %j', (title) => {
    expect(() => combineMessages({ account: { title: 'same' } }, { account: { title } })).toThrow(
      'account.title'
    )
  })

  it('rejects replacing a group with a leaf', () => {
    expect(() => combineMessages({ account: { title: 'Title' } }, { account: 'Account' })).toThrow(
      'shadows core: account'
    )
  })
})
