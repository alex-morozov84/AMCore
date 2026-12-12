// Inspect container metadata before allocating a decoded bitmap. Unsupported
// headers and animation must never be flattened into an apparently valid still.
type Header = { width: number; height: number; animated?: boolean }
function jpeg(view: DataView): Header | undefined {
  if (view.getUint16(0) !== 0xffd8) return
  let i = 2
  while (i < view.byteLength && view.getUint8(i) === 0xff) {
    while (view.getUint8(i) === 0xff) i++
    const marker = view.getUint8(i++)
    const size = view.getUint16(i)
    if (size < 2 || marker === 0xda || marker === 0xd9) return
    if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 8) {
      return { width: view.getUint16(i + 5), height: view.getUint16(i + 3) }
    }
    i += size
  }
}

function png(view: DataView): Header | undefined {
  if (
    view.getUint32(0) !== 0x89504e47 ||
    view.getUint32(4) !== 0x0d0a1a0a ||
    view.getUint32(8) !== 13 ||
    view.getUint32(12) !== 0x49484452
  )
    return
  const dimensions = { width: view.getUint32(16), height: view.getUint32(20) }
  for (let i = 33; i + 8 <= view.byteLength; i += 12 + view.getUint32(i)) {
    const chunk = view.getUint32(i + 4)
    if (chunk === 0x6163544c) return { ...dimensions, animated: true } // acTL
    if (chunk === 0x49444154) return dimensions // IDAT
  }
}

function webp(view: DataView): Header | undefined {
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250) return
  switch (view.getUint32(12)) {
    case 0x56503858: // VP8X
      return {
        width: 1 + (view.getUint32(23, true) >>> 8),
        height: 1 + (view.getUint32(26, true) >>> 8),
        animated: !!(view.getUint8(20) & 2),
      }
    case 0x56503820: // VP8
      if ((view.getUint32(22) & 0xffffff) !== 0x9d012a) return
      return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
    case 0x5650384c: {
      // VP8L
      const bits = view.getUint32(21, true)
      if (view.getUint8(20) !== 0x2f) return
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }
    }
  }
}

export function imageHeader(type: string, bytes: ArrayBuffer) {
  const view = new DataView(bytes)
  try {
    if (type === 'image/jpeg') return jpeg(view)
    if (type === 'image/png') return png(view)
    if (type === 'image/webp') return webp(view)
  } catch {
    // Truncated or incomplete header.
  }
}
