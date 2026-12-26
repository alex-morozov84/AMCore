import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { parseInputInstant } from '@/shared/lib/console-time-zone/input'

import { resolveOwnKeyExpiry, useOwnKeyForm } from './use-own-key-form'

vi.mock('@/shared/lib/zod-error-map', () => ({ useZodErrorMap: () => undefined }))
vi.mock('@/shared/lib/console-time-zone', () => ({
  useTimeZone: () => ({
    ready: true,
    mode: 'local',
    zone: 'America/New_York',
    browserZone: 'America/New_York',
  }),
}))
vi.mock('client-only', () => ({}))
describe('ready expiry conversion', () => {
  const now = Date.UTC(2026, 9, 19)
  it('freezes relative expiry at submit and supports intentional no-expiry', () => {
    expect(resolveOwnKeyExpiry('30', '', now)).toBe('2026-11-18T00:00:00.000Z')
    expect(resolveOwnKeyExpiry('none', '', now)).toBeUndefined()
  })
  it('rejects nonexistent calendar dates, malformed input and past local dates', () => {
    for (const value of ['2027-02-30T12:00', '2020-01-01T12:00', 'bad'])
      expect(() => resolveOwnKeyExpiry('custom', parseInputInstant(value, 'local'), now)).toThrow(
        'INVALID_EXPIRY'
      )
  })
  it('rejects a gap and fold, retaining UTC only for the corrected draft', () => {
    vi.stubEnv('TZ', 'America/New_York')
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      ...new Intl.DateTimeFormat().resolvedOptions(),
      timeZone: 'America/New_York',
    })
    try {
      const { result } = renderHook(() =>
        useOwnKeyForm({} as Parameters<typeof useOwnKeyForm>[0], 'org')
      )
      for (const text of ['2027-03-14T02:30', '2027-11-07T01:30']) {
        act(() => result.current.setCustom(text))
        expect(result.current.draft?.instant).toBeNull()
        expect(() => resolveOwnKeyExpiry('custom', result.current.draft?.instant, now)).toThrow(
          'INVALID_EXPIRY'
        )
      }
      act(() => result.current.input.enterUtc())
      expect(result.current.custom).toBe('2027-11-07T01:30')
      act(() => result.current.setCustom('2027-11-07T06:30'))
      expect(result.current.draft?.instant).toBe('2027-11-07T06:30:00.000Z')
      act(() => result.current.reset())
      expect(result.current.input.mode).toBe('local')
      expect(result.current.custom).toBe('')
    } finally {
      vi.restoreAllMocks()
      vi.unstubAllEnvs()
    }
  })
})
