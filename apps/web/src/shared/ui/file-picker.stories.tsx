import { useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, userEvent, within } from 'storybook/test'

import { fileSizeLabel } from '@/shared/lib/file-size'

import { Button } from './button'
import { FilePicker } from './file-picker'

const maxBytes = 10_485_760
const accept = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
function Draft({ custom = false }: { custom?: boolean }) {
  const [files, setFiles] = useState<File[]>([])
  const t = useTranslations('common.files')
  const formatter = useFormatter()
  const format = (value: number) => formatter.number(value, { maximumFractionDigits: 2 })
  const units = useTranslations('common.files.units')
  const slots = 5 - files.length
  return (
    <div className="grid gap-3">
      <FilePicker
        label={t('attach')}
        maxFiles={slots}
        maxBytes={maxBytes}
        accept={accept}
        camera="environment"
        onFiles={(batch) => setFiles((previous) => [...previous, ...batch])}
        render={
          custom
            ? ({ choose, takePhoto, disabled, dropProps, busy, error }) => (
                <div
                  {...dropProps}
                  aria-busy={busy}
                  className="grid gap-2 rounded-lg border border-dashed bg-muted p-4"
                >
                  <Button disabled={disabled} onClick={choose}>
                    {t('mixed')}
                  </Button>
                  {takePhoto && (
                    <Button variant="outline" disabled={disabled} onClick={takePhoto}>
                      {t('take')}
                    </Button>
                  )}
                  {error && <p role="alert">{error}</p>}
                </div>
              )
            : undefined
        }
      />
      <p role="status">
        {files.length}/5 · {t('maximum', { size: fileSizeLabel(maxBytes, format, units, true) })}{' '}
        {slots === 0 && t('limit')}
      </p>
      {files.map((file, i) => (
        <div key={file.name + '-' + i} className="flex items-center justify-between gap-2">
          <span className="break-all">
            {file.name} · {fileSizeLabel(file.size, format, units)}
          </span>
          <Button
            variant="outline"
            onClick={() => setFiles((items) => items.filter((_, index) => index !== i))}
          >
            {t('remove')}
          </Button>
        </div>
      ))}
    </div>
  )
}
const meta = { title: 'shared/ui/FilePicker', component: Draft } satisfies Meta<typeof Draft>
export default meta
type Story = StoryObj<typeof meta>
export const Attachments: Story = {}
export const CustomDraft: Story = {
  args: { custom: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const field = canvas.getByLabelText('Attach')
    const photo = new File(['photo'], 'receipt.jpg', { type: 'image/jpeg' })
    const doc = new File(['%PDF'], 'invoice.pdf', { type: 'application/pdf' })
    await userEvent.upload(field, [photo, doc])
    await expect(await canvas.findByText(/invoice.pdf/)).toBeVisible()
    await userEvent.upload(field, [doc, doc, doc, doc])
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Too many files')
    await userEvent.upload(field, [photo, doc, photo])
    await expect(canvas.getByRole('button', { name: 'Choose photos or files' })).toBeDisabled()
    await userEvent.click(canvas.getAllByRole('button', { name: 'Remove' })[0]!)
    await expect(canvas.getByRole('status')).toHaveTextContent('4/5')
  },
}
