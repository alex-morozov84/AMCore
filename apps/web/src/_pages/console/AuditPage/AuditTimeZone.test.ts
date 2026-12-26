import { afterEach, describe, expect, it, vi } from 'vitest'

import { formatInputInstant, parseInputInstant } from './AuditTimeZone'

afterEach(() => vi.unstubAllEnvs())

describe('audit date-time input', () => {
  it.each(['utc', 'local'] as const)(
    'preserves an exact instant on untouched Apply in %s mode',
    (mode) => {
      const instant = '2026-09-24T12:04:55.123Z'
      expect(parseInputInstant(formatInputInstant(instant, mode), mode)).toBe(instant)
    }
  )

  it.each([
    ['Australia/Lord_Howe', '2026-04-05T01:45'],
    ['Australia/Lord_Howe', '2026-10-04T02:15'],
    ['Antarctica/Casey', '2020-03-08T01:30'],
  ])('rejects gaps and folds in %s at %s', (zone, text) => {
    vi.stubEnv('TZ', zone)
    expect(parseInputInstant(text, 'local')).toBeNull()
  })

  it('keeps millisecond precision across midnight in Kathmandu', () => {
    vi.stubEnv('TZ', 'Asia/Kathmandu')
    for (const fraction of ['000', '123']) {
      expect(parseInputInstant('2026-01-01T00:01:00.' + fraction, 'local')).toBe(
        '2025-12-31T18:16:00.' + fraction + 'Z'
      )
    }
    expect(parseInputInstant('2026-02-29T12:00', 'utc')).toBeNull()
  })

  it('accepts native minute input as an exact zero-second instant', () => {
    expect(parseInputInstant('2026-09-24T12:04', 'utc')).toBe('2026-09-24T12:04:00.000Z')
  })

  it('rejects nonexistent and repeated wall times during New York clock changes', () => {
    vi.stubEnv('TZ', 'America/New_York')
    expect(parseInputInstant('2026-03-08T02:30:00', 'local')).toBeNull()
    expect(parseInputInstant('2026-11-01T01:30:00', 'local')).toBeNull()
    expect(parseInputInstant('2026-11-01T03:30:00', 'local')).toBe('2026-11-01T08:30:00.000Z')
  })
})
