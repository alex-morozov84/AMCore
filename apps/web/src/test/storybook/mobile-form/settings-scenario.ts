import { expect, userEvent, waitFor, within } from 'storybook/test'

export async function verifySettings(canvasElement: HTMLElement) {
  const page = within(canvasElement.ownerDocument.body)
  await userEvent.click(page.getByRole('button', { name: 'Dark' }))
  await expect(page.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true')
  await expect(canvasElement.ownerDocument.documentElement).toHaveClass('dark')
  await expect(canvasElement.ownerDocument.querySelectorAll('[data-slot=toast]')).toHaveLength(0)
  await userEvent.click(page.getByRole('button', { name: 'Edit settings' }))

  const field = page.getByLabelText('Refresh interval (seconds)')
  await userEvent.clear(field)
  await userEvent.type(field, '90')
  const trigger = page.getByRole('button', { name: 'Choose filter: All items' })
  await userEvent.click(trigger)
  await userEvent.click(await page.findByRole('button', { name: 'Close filter' }))
  await waitFor(() => expect(trigger).toHaveFocus())
  await expect(field).toHaveValue('90')

  const save = page.getByRole('button', { name: 'Save settings' })
  await userEvent.click(save)
  await expect(await page.findByText('Could not save your settings. Try again.')).toBeVisible()
  await expect(field).toHaveValue('90')
  await userEvent.click(save)
  const title = await page.findByText('Settings saved', { exact: true })
  await expect(page.getAllByText('Settings saved', { exact: true })).toHaveLength(1)
  await waitFor(() => {
    const { x, y, width, height } = title.getBoundingClientRect()
    const hit = title.ownerDocument.elementFromPoint(x + width / 2, y + height / 2)
    expect(title.contains(hit)).toBe(true)
  })
  await expect(field).toBeVisible()
}
