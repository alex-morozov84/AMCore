import { afterEach, expect, it, vi } from 'vitest'

import { videoSession } from './session'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each(['permission', 'labels'])(
  'releases pending camera access when hidden during %s',
  async (phase) => {
    const pending = Promise.withResolvers<never[]>()
    const stop = vi.fn()
    const stream = { getTracks: () => [{ stop }] }
    const enumerateDevices = vi.fn().mockResolvedValueOnce([]).mockReturnValue(pending.promise)
    const getUserMedia = vi.fn(async () => {
      if (phase === 'permission') await pending.promise
      return stream
    })
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices, getUserMedia } })
    vi.stubGlobal('MediaRecorder', { isTypeSupported: () => true })
    const publish = vi.fn()
    const attempt = videoSession({ maxBytes: 100, accept: ['video/mp4'] }, publish, {})
    const opening = attempt.open()
    await vi.waitFor(() =>
      expect(phase === 'permission' ? getUserMedia : enumerateDevices).toHaveBeenCalledTimes(
        phase === 'permission' ? 1 : 2
      )
    )
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    if (phase === 'labels') expect(stop).toHaveBeenCalledOnce()
    hidden.mockReturnValue(false)
    pending.resolve([])
    await opening
    expect(stop).toHaveBeenCalledOnce()
    expect(publish).toHaveBeenLastCalledWith({ phase: 'error', error: 'interrupted' })
  }
)

it('restores both dimensions of a 4:3 camera after rejected UHD frames', async () => {
  const initial = { width: 1440, height: 1080 }
  let settings = initial
  const track = Object.assign(new EventTarget(), {
    getSettings: () => settings,
    stop: vi.fn(),
    applyConstraints: vi.fn(async ({ width, height }) => {
      settings = { width: width.exact, height: height.exact }
    }),
  })
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
    getAudioTracks: () => [track],
  }
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } })
  vi.stubGlobal('MediaRecorder', { isTypeSupported: () => true })
  vi.stubGlobal('MediaStream', class {})
  const video = { pause: vi.fn(), play: vi.fn(), requestVideoFrameCallback: undefined as unknown }
  const publish = vi.fn()
  const attempt = videoSession({ maxBytes: 100, accept: ['video/mp4'] }, publish, {})
  try {
    await attempt.connect(video as unknown as HTMLVideoElement)
    await attempt.open()
    // The browser reports the requested track size but keeps presenting 4:3 frames.
    video.requestVideoFrameCallback = (cb: VideoFrameRequestCallback) => {
      queueMicrotask(() => cb(0, initial as VideoFrameCallbackMetadata))
      return 1
    }
    await attempt.setResolution(2160)
    expect(track.applyConstraints).toHaveBeenCalledTimes(2)
    expect(settings).toEqual(initial)
    expect(publish).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: 'ready', refused: true })
    )
  } finally {
    attempt.dispose()
  }
})
