import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ConsoleTimeZoneProvider, useConsoleTimeZone } from './index'

vi.mock('client-only', () => ({}))
afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

function Consumer() {
  const { mode } = useConsoleTimeZone()
  return <output>{mode}</output>
}
function tree(mode: 'local' | 'utc' = 'local') {
  return (
    <ConsoleTimeZoneProvider value={{ mode, browserZone: 'Europe/Paris' }}>
      <Consumer />
    </ConsoleTimeZoneProvider>
  )
}

describe('Console time-zone preference', () => {
  it('follows account mode even with unavailable storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const view = render(tree())
    expect(screen.getByText('local')).toBeInTheDocument()
    view.rerender(tree('utc'))
    expect(screen.getByText('utc')).toBeInTheDocument()
  })

  it('hydrates each consumer with UTC before applying persisted local mode', async () => {
    const errors = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(tree())
    expect(container.textContent).toBe('utc')
    let root!: ReturnType<typeof hydrateRoot>
    await act(async () => {
      root = hydrateRoot(container, tree(), { onRecoverableError: errors })
    })
    expect(container.textContent).toBe('local')
    expect(errors).not.toHaveBeenCalled()
    act(() => root.unmount())
    container.remove()
  })
})
