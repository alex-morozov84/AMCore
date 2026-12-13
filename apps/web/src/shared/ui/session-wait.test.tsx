import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { markPortalSessionChanged } from '@/shared/api/portal-session-marker'

import en from '../../../messages/en.json'

import { SessionWait } from './session-wait'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('@/shared/lib/route-progress/use-route-progress-router', () => ({
  useRouteProgressRouter: () => ({ refresh }),
}))

beforeEach(() => {
  vi.useFakeTimers()
  refresh.mockReset()
  localStorage.clear()
})
afterEach(() => vi.useRealTimers())

function prepare() {
  const client = new QueryClient()
  return (child: React.ReactNode) => (
    <NextIntlClientProvider locale="en" messages={en}>
      <QueryClientProvider client={client}>{child}</QueryClientProvider>
    </NextIntlClientProvider>
  )
}

it('shares one automatic attempt across page and layout, even with equal pauses', async () => {
  const wrap = prepare()
  const { rerender } = render(wrap(<SessionWait key="page" response="first" seconds={1} />))
  await act(() => vi.advanceTimersByTimeAsync(999))
  expect(refresh).not.toHaveBeenCalled()
  await act(() => vi.advanceTimersByTimeAsync(1))
  expect(refresh).toHaveBeenCalledOnce()

  rerender(wrap(<SessionWait key="layout" response="second" seconds={1} />))
  const button = screen.getByRole('button', { name: en.common.retry })
  expect(button).toBeDisabled()
  await act(() => vi.advanceTimersByTimeAsync(999))
  expect(button).toBeDisabled()
  await act(() => vi.advanceTimersByTimeAsync(1))
  expect(refresh).toHaveBeenCalledOnce()
  fireEvent.click(button)
  fireEvent.click(button)
  expect(refresh).toHaveBeenCalledTimes(2)
})

it('preserves the waiting period across remount and stops the old retry after a session change', async () => {
  const wrap = prepare()
  const retry = vi.fn()
  const response = new Error('test refusal')
  const { rerender } = render(wrap(<SessionWait response={response} seconds={3} retry={retry} />))
  await act(() => vi.advanceTimersByTimeAsync(1000))
  rerender(wrap(null))
  rerender(wrap(<SessionWait response={response} seconds={3} retry={retry} />))
  await act(() => vi.advanceTimersByTimeAsync(1999))
  expect(retry).not.toHaveBeenCalled()
  markPortalSessionChanged()
  await act(() => vi.advanceTimersByTimeAsync(1))
  expect(retry).not.toHaveBeenCalled()
})

it.each([true, false])(
  'uses the longer wait when both readers are refused, page first %s',
  async (pageFirst) => {
    const wrap = prepare()
    const retry = vi.fn()
    const browser = (
      <SessionWait key="browser" response={new Error('refusal')} seconds={7} retry={retry} />
    )
    const page = <SessionWait key="page" response="page refusal" seconds={1} />
    const { rerender } = render(wrap(pageFirst ? page : browser))
    rerender(wrap(pageFirst ? [page, browser] : [browser, page]))
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('7')
    const button = screen.getByRole('button', { name: en.common.retry })
    await act(() => vi.advanceTimersByTimeAsync(6999))
    expect(button).toBeDisabled()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(retry).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
    fireEvent.click(button)
    expect(refresh).toHaveBeenCalledOnce()
  }
)
