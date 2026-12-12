import { imageHeader } from './image-header'

import 'client-only'

export type ImagePolicy = {
  sourceBytes: number
  sourcePixels: number
  sourceEdge: number
  maxPixels: number
  maxEdge: number
  targetEdge: number
}

export type ImageFailure = 'sourceLarge' | 'prepareFailed' | 'invalidType' | 'copyLarge'

async function encode(bitmap: ImageBitmap, type: string, edge: number, quality: number) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
  } finally {
    canvas.width = canvas.height = 0
  }
}

async function resize(
  file: File,
  policy: ImagePolicy,
  maxBytes: number
): Promise<File | ImageFailure> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const longest = Math.max(bitmap.width, bitmap.height)
    const shortest = Math.min(bitmap.width, bitmap.height)
    const edge = Math.min(
      policy.targetEdge,
      policy.maxEdge,
      Math.floor(Math.sqrt((policy.maxPixels * longest) / shortest))
    )
    for (const factor of [1, 0.75, 0.5]) {
      const target = Math.floor(edge * factor)
      const blob = await encode(bitmap, file.type, target, factor === 1 ? 0.9 : 0.82)
      if (!blob || blob.type !== file.type) return 'prepareFailed'
      if (blob.size > maxBytes) continue
      const result = imageHeader(blob.type, await blob.slice(0, 65536).arrayBuffer())
      if (
        !result ||
        result.animated ||
        result.width * result.height > policy.maxPixels ||
        Math.max(result.width, result.height) > policy.maxEdge
      )
        return 'prepareFailed'
      return new File([blob], file.name, { type: blob.type })
    }
    return 'copyLarge'
  } finally {
    bitmap.close()
  }
}

/** Returns the same file when it fits. Limits on source data apply before decoding. */
export async function prepareImage(
  file: File,
  policy: ImagePolicy,
  maxBytes: number
): Promise<File | ImageFailure> {
  if (file.size > policy.sourceBytes) return 'sourceLarge'
  try {
    const header = imageHeader(file.type, await file.slice(0, 1024 * 1024).arrayBuffer())
    if (!header?.width || !header.height) return 'prepareFailed'
    if (header.animated) return 'invalidType'
    const pixels = header.width * header.height
    const longest = Math.max(header.width, header.height)
    if (longest > policy.sourceEdge || pixels > policy.sourcePixels) return 'sourceLarge'
    if (file.size <= maxBytes && pixels <= policy.maxPixels && longest <= policy.maxEdge)
      return file
    return await resize(file, policy, maxBytes)
  } catch {
    return 'prepareFailed'
  }
}
