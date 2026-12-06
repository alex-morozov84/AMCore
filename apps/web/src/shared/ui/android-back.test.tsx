import { useRef, useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { AlertDialog, AlertDialogContent, AlertDialogTitle } from './alert-dialog'
import { useAndroidBackLayer } from './android-back-popup'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './dialog'
import { Popover, PopoverContent, PopoverTrigger } from './popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select'

const active = new Set<EventTarget>()

function installAndroid() {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android')
  vi.stubGlobal(
    'CloseWatcher',
    class extends EventTarget {
      constructor() {
        super()
        active.add(this)
      }

      destroy() {
        active.delete(this)
      }
    }
  )
  return {
    active,
    back: () => {
      const current = [...active][0]!
      expect(active.size).toBe(1)
      active.delete(current)
      current.dispatchEvent(new Event('close'))
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function NewForm() {
  return (
    <Dialog>
      <DialogTrigger>Open form</DialogTrigger>
      <DialogContent closeLabel="Close form">
        <DialogTitle>Editor</DialogTitle>
        <input aria-label="Draft" />
        <Select defaultValue="one" items={[{ value: 'one', label: 'One' }]}>
          <SelectTrigger aria-label="Duration">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="one">One</SelectItem>
          </SelectContent>
        </Select>
        <Popover>
          <PopoverTrigger>Details</PopoverTrigger>
          <PopoverContent>Help</PopoverContent>
        </Popover>
      </DialogContent>
    </Dialog>
  )
}

it('closes the top stock popup while keeping an uncontrolled form and its draft', async () => {
  const { active, back } = installAndroid()
  render(<NewForm />)
  fireEvent.click(screen.getByText('Open form'))
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'Edited' } })
  fireEvent.click(screen.getByLabelText('Duration'))
  await waitFor(() => expect(screen.getByRole('option', { name: 'One' })).toBeVisible())
  act(back)
  expect(screen.queryByRole('option')).toBeNull()
  expect(screen.getByLabelText('Draft')).toHaveValue('Edited')
  fireEvent.click(screen.getByText('Details'))
  await waitFor(() => expect(screen.getByText('Help')).toBeVisible())
  act(back)
  expect(screen.queryByText('Help')).toBeNull()
  expect(screen.getByLabelText('Draft')).toHaveValue('Edited')
  act(back)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(active.size).toBe(0)
})

function GuardedForm({ pending, native }: { pending?: boolean; native?: boolean }) {
  const [warning, setWarning] = useState(false)
  const element = useRef<HTMLDivElement>(null)
  useAndroidBackLayer(element, native === true && warning)
  return (
    <>
      <Dialog
        open
        onOpenChange={(open, details) => {
          if (open) return
          details.cancel()
          if (!pending) setWarning(true)
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogTitle>Editor</DialogTitle>
        </DialogContent>
      </Dialog>
      {native ? (
        <div ref={element} hidden={!warning}>
          <button onClick={() => setWarning(false)}>Close external popup</button>
        </div>
      ) : (
        <AlertDialog open={warning} onOpenChange={setWarning}>
          <AlertDialogContent>
            <AlertDialogTitle>Discard changes?</AlertDialogTitle>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  )
}

it('preserves a refusal and closes only a sibling warning on the next request', () => {
  const { back } = installAndroid()
  const { rerender } = render(<GuardedForm pending />)
  act(back)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  rerender(<GuardedForm />)
  act(back)
  expect(screen.getByRole('alertdialog')).toBeVisible()
  act(back)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.getByRole('dialog', { name: 'Editor' })).toBeVisible()
  act(() => {
    back()
    back()
  })
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.getByRole('dialog', { name: 'Editor' })).toBeVisible()
})

it('yields the gesture to an external native owner until the popup closes', () => {
  const { active, back } = installAndroid()
  render(<GuardedForm native />)
  act(back)
  expect(active.size).toBe(0)
  fireEvent.click(screen.getByText('Close external popup'))
  expect(active.size).toBe(1)
  expect(screen.getByRole('dialog', { name: 'Editor' })).toBeVisible()
})
