import type { Request } from 'express'

import { LOCALE_CATALOGUES, SERVED_LOCALES } from '@amcore/shared'

import { negotiateLocale } from './locale-negotiation'

/**
 * Build a minimal Request stand-in. `acceptsLanguages` is a jest mock so we can
 * assert negotiation no longer depends on Express request methods.
 */
function makeReq(header: string | undefined, match: string | false): Request {
  return {
    headers: header === undefined ? {} : { 'accept-language': header },
    acceptsLanguages: jest.fn(() => match),
  } as unknown as Request
}

describe('negotiateLocale', () => {
  it('returns undefined and skips negotiation when the header is absent', () => {
    const req = makeReq(undefined, 'ru')
    expect(negotiateLocale(req)).toBeUndefined()
    expect(req.acceptsLanguages).not.toHaveBeenCalled()
  })

  it('returns undefined for a blank header without negotiating', () => {
    const req = makeReq('   ', 'ru')
    expect(negotiateLocale(req)).toBeUndefined()
    expect(req.acceptsLanguages).not.toHaveBeenCalled()
  })

  it('returns undefined for a present header that matches no supported locale', () => {
    const req = makeReq('zz-ZZ,zz;q=0.9', false)
    expect(negotiateLocale(req)).toBeUndefined()
    expect(req.acceptsLanguages).not.toHaveBeenCalled()
  })

  it('returns the negotiated supported locale for a matching header', () => {
    // Any served locale works; the first one keeps the test valid for every build setting.
    const served = SERVED_LOCALES[0]
    const req = makeReq(`${served};q=0.9`, served)
    expect(negotiateLocale(req)).toBe(served)
  })

  it('does not select a shipped locale that this build does not serve', () => {
    const unserved = LOCALE_CATALOGUES.find((locale) => !SERVED_LOCALES.includes(locale))
    if (!unserved) return // every shipped locale is served in this build
    const req = { headers: { 'accept-language': `${unserved};q=1` } } as Request
    expect(negotiateLocale(req)).toBeUndefined()
  })

  const [first, second = first] = SERVED_LOCALES
  const region = new Intl.Locale(first).maximize().region
  const regional = region ? `${first}-${region}` : first

  it.each([
    [`${regional},${second};q=0.5`, first],
    [`${second};q=0.1,${first};q=0.9`, first],
    [SERVED_LOCALES.map((locale) => `${locale};q=0`).join(','), undefined],
    ['zz;q=1,*;q=0.1', first],
  ])('uses the actual parser for %s without an Express request', (header, expected) => {
    const req = { headers: { 'accept-language': header } } as Request
    expect(negotiateLocale(req)).toBe(expected)
  })
})
