import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, userEvent, within } from 'storybook/test'

import { useVideoRecorder } from '@/shared/lib/video-recorder'

import { Button } from './button'
import { FilePicker } from './file-picker'
import { VideoPicker } from './video-picker'

const policy = {
  accept: ['video/mp4', 'video/quicktime', 'video/webm'],
  maxBytes: 50_000_000,
  maxSeconds: 30,
}

function InlineCamera({ onFile }: { onFile: (file: File) => void }) {
  const t = useTranslations('videoPicker')
  const { state, cancel, open, record, stop, previewKey, previewRef, available } =
    useVideoRecorder(policy)
  const idle = state.phase === 'idle'
  const live = state.phase === 'ready' || state.phase === 'recording'
  return (
    <>
      {(idle || state.phase === 'error') && (
        <>
          <FilePicker
            label={t('choose')}
            accept={policy.accept}
            maxBytes={policy.maxBytes}
            maxFiles={1}
            onFiles={([file]) => {
              cancel()
              onFile(file)
            }}
          />
          {available && (
            <Button onClick={open}>
              {t('shoot')} ·{' '}
              {t('permission', { seconds: policy.maxSeconds, size: policy.maxBytes / 1e6 })}
            </Button>
          )}
        </>
      )}
      {state.phase === 'error' && <p role="alert">{t(state.error)}</p>}
      {(live || state.phase === 'opening') && (
        <video
          className="max-h-64 w-full"
          key={previewKey}
          ref={previewRef}
          muted
          playsInline
          aria-label={t('live')}
        />
      )}
      {state.phase === 'opening' && <p role="status">{t('opening')}</p>}
      {state.phase === 'ready' && (
        <Button disabled={!!state.health} onClick={record}>
          {t('start')}
        </Button>
      )}
      {state.phase === 'recording' && (
        <Button onClick={stop}>
          {t('stop')} · {state.seconds}/{policy.maxSeconds}
        </Button>
      )}
      {state.phase === 'finishing' && <p role="status">{t('finishing')}</p>}
      {state.phase === 'review' && (
        <>
          {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- The user's draft has no caption track. */}
          <video
            className="max-h-64 w-full"
            src={state.url}
            controls
            playsInline
            aria-label={t('review')}
          />
          <p>{t('discard')}</p>
          <Button
            onClick={() => {
              onFile(state.file)
              cancel()
            }}
          >
            {t('attach')}
          </Button>
        </>
      )}
      {!idle && (
        <Button variant="outline" onClick={cancel}>
          {t('close')}
        </Button>
      )}
    </>
  )
}

function Draft({ inline = false }: { inline?: boolean }) {
  const [file, setFile] = useState<File>()
  return (
    <div className="grid max-w-md gap-3">
      {inline ? <InlineCamera onFile={setFile} /> : <VideoPicker {...policy} onFile={setFile} />}
      <output>{file?.name}</output>
    </div>
  )
}
const meta = { title: 'shared/ui/VideoPicker', component: Draft } satisfies Meta<typeof Draft>
export default meta
type Story = StoryObj<typeof meta>
export const Standard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.upload(
      canvas.getByLabelText('Attach video'),
      new File(['fixture'], 'sample.mov', { type: 'video/quicktime' })
    )
    await expect(await canvas.findByText('sample.mov')).toBeVisible()
  },
}
export const Inline: Story = { args: { inline: true } }
