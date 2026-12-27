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
