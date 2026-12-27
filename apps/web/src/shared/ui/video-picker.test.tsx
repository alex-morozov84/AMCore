import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { useVideoRecorder } from '@/shared/lib/video-recorder'

import { VideoPicker } from './video-picker'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({ number: String }),
}))
const policy = { accept: ['video/mp4', 'video/quicktime'], maxBytes: 10 }
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('keeps the existing file when a replacement exceeds the byte limit and accepts MOV without capture', async () => {
  const receive = vi.fn()
  const { container } = render(<VideoPicker {...policy} onFile={receive} />)
  const field = container.querySelector('input[type=file]')!
  expect(field.hasAttribute('capture')).toBe(false)
  const select = (size: number) =>
    fireEvent.change(field, {
      target: {
        files: [new File([new Uint8Array(size)], 'clip.mov', { type: 'video/quicktime' })],
      },
    })
  select(10)
  await waitFor(() => expect(receive).toHaveBeenCalledOnce())
  select(11)
  await screen.findByRole('alert')
  expect(receive).toHaveBeenCalledOnce()
  select(9)
  await waitFor(() => expect(receive).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('alert')).toBeNull()
})

function Alternate() {
  const { open, record, stop, previewRef, previewKey, state } = useVideoRecorder(policy)
  return (
    <>
      <video muted playsInline ref={previewRef} key={previewKey} />
      <button
        onClick={state.phase === 'ready' ? record : state.phase === 'recording' ? stop : open}
      >
        {state.phase}
      </button>
      <output>
        {state.phase === 'review' ? state.file.size : state.phase === 'error' ? state.error : null}
      </output>
    </>
  )
}

function simulate(size: number) {
  const end = vi.fn()
  const track = Object.assign(new EventTarget(), {
    stop: end,
    getSettings: () => ({}),
    readyState: 'live',
  })
  class Stream {
    getTracks() {
      return [track]
    }
    getAudioTracks() {
      return [track]
    }
    getVideoTracks() {
      return [track]
    }
  }
  const start = vi.fn()
  class Recorder extends EventTarget {
    static isTypeSupported() {
      return true
    }
    start = start
    stop() {
      this.dispatchEvent(
        Object.assign(new Event('dataavailable'), {
          data: new Blob([new Uint8Array(size)], { type: 'video/mp4' }),
        })
      )
      this.dispatchEvent(new Event('stop'))
    }
  }
  vi.stubGlobal('MediaRecorder', Recorder)
  vi.stubGlobal('MediaStream', Stream)
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => new Stream() } })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  const revoke = vi.fn()
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:local', revokeObjectURL: revoke })
  return { end, start, revoke }
}

it.each([10, 11])('supports an independent recorder view with %i bytes', async (size) => {
  const { end, start, revoke } = simulate(size)
  const { unmount } = render(<Alternate />)
  const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))
  await press('idle')
  await press('ready')
  expect(start).toHaveBeenCalledWith(1000)
  await press('recording')
  await screen.findByText(size === 10 ? '10' : 'tooLarge')
  expect(end).toHaveBeenCalledOnce()
  unmount()
  expect(revoke).toHaveBeenCalledTimes(size === 10 ? 1 : 0)
})
