import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { Dialog, DialogContent, DialogTitle } from './dialog'
import { FilePicker } from './file-picker'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

it('keeps Escape inside a source menu while the trigger press is opening it', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'capture')
  Object.defineProperty(HTMLInputElement.prototype, 'capture', { configurable: true, value: '' })
  try {
    const changeParent = vi.fn()
    render(
      <Dialog open onOpenChange={changeParent}>
        <DialogContent closeLabel="Close">
          <DialogTitle>Profile</DialogTitle>
          <FilePicker
            label="Photo"
            accept={['image/jpeg']}
            maxFiles={1}
            maxBytes={10_000}
            camera="user"
            onFiles={vi.fn()}
          />
        </DialogContent>
      </Dialog>
    )
    const button = screen.getByRole('button', { name: 'Photo' })
    button.focus()
    fireEvent.pointerDown(button, { pointerType: 'mouse' })
    fireEvent.mouseDown(button, { button: 0 })
    fireEvent.keyDown(button, { key: 'Escape' })
    await act(() => new Promise<void>((done) => requestAnimationFrame(() => done())))
    expect(changeParent).not.toHaveBeenCalled()
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveFocus()
    fireEvent.keyDown(button, { key: 'Escape' })
    expect(changeParent).toHaveBeenCalledWith(false, expect.anything())
  } finally {
    if (descriptor) Object.defineProperty(HTMLInputElement.prototype, 'capture', descriptor)
    else Reflect.deleteProperty(HTMLInputElement.prototype, 'capture')
  }
})
