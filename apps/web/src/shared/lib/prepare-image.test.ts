import { afterEach, describe, expect, it, vi } from 'vitest'

import { fileSizeLabel } from './file-size'
import { imageHeader } from './image-header'
import { prepareImage } from './prepare-image'

const limit = 2_097_152
const policy = {
  sourceBytes: limit * 2,
  sourceEdge: 8000,
  sourcePixels: 40_000_000,
  maxPixels: 8_000_000,
  maxEdge: 8000,
  targetEdge: 1600,
}
const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQI12NgYGBgAAAABQABXvMqOgAAAABJRU5ErkJggg=='
  ),
  (c) => c.charCodeAt(0)
)
const file = (size: number) =>
  new File([png, new Uint8Array(size - png.length)], 'photo.png', { type: 'image/png' })

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('image preparation', () => {
  it('passes a fitting photo through unchanged and refuses animation before decoding', async () => {
    const still = file(limit)
    expect(await prepareImage(still, policy, limit)).toBe(still)
    const animated = png.slice()
    animated.set([97, 99, 84, 76], 37)
    expect(
      await prepareImage(new File([animated], 'a.png', { type: 'image/png' }), policy, limit)
    ).toBe('invalidType')
    const webp = Uint8Array.from(
      'RIFF0000WEBPVP8X0000' + String.fromCharCode(2) + '000000000',
      (c) => c.charCodeAt(0)
    )
    expect(imageHeader('image/webp', webp.buffer)).toMatchObject({ animated: true })
  })
  it.each([limit - 1, limit, limit + 1])('checks the encoded copy at %i bytes', async (size) => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', async () => ({ width: 4000, height: 3000, close }))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) =>
      callback(file(size))
    )
    const result = await prepareImage(file(limit + 5), policy, limit)
    if (size > limit) expect(result).toBe('copyLarge')
    else expect(result).toMatchObject({ size, type: 'image/png' })
    expect(close).toHaveBeenCalledOnce()
  })
  it('keeps decimal maxima below or equal to their byte budgets', () => {
    expect(
      fileSizeLabel(
        10_485_760,
        (n) => n.toFixed(2).replace('.', ','),
        () => 'MB',
        true
      )
    ).toBe('10,48 MB')
    expect(fileSizeLabel(10_000_000, String, (unit) => unit, true)).toBe('10 mb')
  })
})
