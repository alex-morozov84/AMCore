import { afterEach, expect, it, vi } from 'vitest'

import { watchPreview } from './preview'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function fixture() {
  vi.useFakeTimers()
  vi.stubGlobal('MediaStreamTrackProcessor', undefined)
  const events = new AbortController()
  let present: VideoFrameRequestCallback
  const pause = vi.fn()
  const video = {
    requestVideoFrameCallback(callback: VideoFrameRequestCallback) {
      present = callback
      return 1
    },
    cancelVideoFrameCallback: vi.fn(),
    pause,
    play: vi.fn().mockResolvedValue(undefined),
  }
  const notify = vi.fn()
  const fail = vi.fn()
  vi.stubGlobal('MediaStream', class {})
  const fresh = watchPreview(
    video as unknown as HTMLVideoElement,
    { readyState: 'live' } as MediaStreamTrack,
    events.signal,
    () => true,
    () => false,
    notify,
    fail
  )
  const frame = (mediaTime: number, presentedFrames: number) =>
    present(0, { mediaTime, presentedFrames } as VideoFrameCallbackMetadata)
  return { frame, pause, notify, fail, fresh, events }
}

it('keeps WebKit previews alive when only the presentation counter advances', async () => {
  const { frame, pause, notify, fail, fresh, events } = fixture()
  for (let i = 1; i <= 8; i++) {
    frame(0, i)
    await vi.advanceTimersByTimeAsync(500)
  }
  expect(notify.mock.calls).toEqual([['waitingFrames'], []])
  expect(fresh()).toBe(true)
  expect(pause).not.toHaveBeenCalled()
  events.abort()
  await vi.advanceTimersByTimeAsync(5000)
  expect(fail).not.toHaveBeenCalled()
})

it('recovers once and rejects repeated displays of the same nonzero timestamp', async () => {
  const { frame, pause, fail, events } = fixture()
  for (let i = 1; i <= 7; i++) {
    frame(1, i)
    await vi.advanceTimersByTimeAsync(400)
  }
  expect(pause).toHaveBeenCalledTimes(1)
  expect(fail).toHaveBeenCalledWith('stalled')
  events.abort()
})
