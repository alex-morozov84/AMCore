import { afterEach, expect, it, vi } from 'vitest'

import { acquireCamera, type Cameras } from './source'

afterEach(() => vi.unstubAllGlobals())

function device(id: string) {
  const stop = vi.fn()
  const track = { stop, getSettings: () => ({ deviceId: id }) }
  return { getTracks: () => [track], getVideoTracks: () => [track], stop }
}

function setup() {
  const devices = [10, 2, 7].map((index) => ({
    kind: 'videoinput',
    label: 'camera ' + index + ', facing back',
    deviceId: String(index),
  }))
  const enumerateDevices = vi.fn().mockResolvedValue(devices)
  const getUserMedia = vi.fn()
  vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices, getUserMedia } })
  return { enumerateDevices, getUserMedia, signal: new AbortController().signal }
}

it('rechecks hidden labels once and opens the lowest rear index before honoring manual selection', async () => {
  const { getUserMedia, enumerateDevices, signal } = setup()
  enumerateDevices.mockResolvedValueOnce([])
  const initial = device('10')
  getUserMedia.mockResolvedValueOnce(initial).mockImplementation(({ video }) => {
    expect(initial.stop).toHaveBeenCalledOnce()
    return device(video.deviceId.exact)
  })
  const cameras: Cameras = {}
  const first = await acquireCamera(cameras, signal)
  expect(first?.rear.map((d) => d.id)).toEqual(['2', '7', '10'])
  expect(first?.stream.getVideoTracks()[0]?.getSettings().deviceId).toBe('2')
  first?.stream.getTracks().forEach((t) => t.stop())
  await acquireCamera(cameras, signal, 'environment', '7')
  expect(getUserMedia.mock.calls[2]?.[0].video.deviceId.exact).toBe('7')
})

it('restores the previous source on failure but never retries denied access', async () => {
  const { getUserMedia, signal } = setup()
  getUserMedia
    .mockRejectedValueOnce(new DOMException('busy', 'NotReadableError'))
    .mockResolvedValueOnce(device('2'))
  const cameras = { previous: '2' }
  const restored = await acquireCamera(cameras, signal, 'environment', '7')
  expect(restored).toMatchObject({ flipFailed: true, nextRear: '10' })
  expect(getUserMedia).toHaveBeenCalledTimes(2)
  expect(getUserMedia.mock.calls[1]?.[0].video.deviceId.exact).toBe('2')
  getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
  await expect(acquireCamera(cameras, signal, 'user')).rejects.toMatchObject({
    name: 'NotAllowedError',
  })
  expect(getUserMedia).toHaveBeenCalledTimes(3)
})

it('releases late device grants after cancellation', async () => {
  const { getUserMedia } = setup()
  const events = new AbortController()
  const stream = device('2')
  getUserMedia.mockImplementation(() => {
    events.abort()
    return stream
  })
  await acquireCamera({}, events.signal)
  expect(stream.stop).toHaveBeenCalledOnce()
})
