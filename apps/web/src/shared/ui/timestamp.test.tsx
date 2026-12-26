import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { NextIntlClientProvider } from 'next-intl'
import { act } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { formats } from '@/i18n/request'
import { ConsoleTimeZoneProvider } from '@/shared/lib/console-time-zone'

import { Timestamp, useInstantText } from './timestamp'

vi.mock('server-only', () => ({}))

function SessionDate({ createdAt }: { createdAt: string }) {
  const format = useInstantText()
  return <span>{format(createdAt, 'long')}</span>
}

it('hydrates UTC, then applies the device day with each original format and keeps a fixed reference', async () => {
  const value = '2026-12-24T22:30:01Z'
  const tree = (mode: 'utc' | 'local') => (
    <NextIntlClientProvider locale="ru" messages={{ common: {} }} timeZone="UTC" formats={formats}>
      <ConsoleTimeZoneProvider value={{ mode, browserZone: 'Europe/Moscow' }}>
        <SessionDate createdAt={value} />
        <Timestamp value={value} seconds variant="inline" />
        <Timestamp value={value} variant="date" timeZone="UTC" />
      </ConsoleTimeZoneProvider>
    </NextIntlClientProvider>
  )
  const container = document.createElement('div')
  container.innerHTML = renderToString(tree('local'))
  expect(container.querySelector('time')?.textContent).toBe('2026-12-24, 22:30:01')
  const errors = vi.fn()
  let root!: ReturnType<typeof hydrateRoot>
  await act(async () => {
    root = hydrateRoot(container, tree('local'), { onRecoverableError: errors })
  })
  try {
    expect(errors).not.toHaveBeenCalled()
    expect(container.firstElementChild?.textContent).toBe(
      new Intl.DateTimeFormat('ru', { ...formats.dateTime.long, timeZone: 'Europe/Moscow' }).format(
        new Date(value)
      )
    )
    expect(container.querySelector('time')?.textContent).toBe('25.12.2026, 01:30:01')
    expect(container.lastElementChild?.textContent).toBe('24.12.2026')
    act(() => root.render(tree('utc')))
    expect(container.querySelector('time')?.textContent).toBe('24.12.2026, 22:30:01')
    expect(container.querySelector('time')?.dateTime).toBe(value)
  } finally {
    act(() => root.unmount())
  }
})
