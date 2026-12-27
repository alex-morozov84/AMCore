import 'client-only'
export type Lens = { id: string; index: number }
export type Cameras = { rear?: Lens[]; back?: string; front?: string; previous?: string }

export function stopTracks(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop())
}

function acquire(side?: 'user' | 'environment', id?: string) {
  return navigator.mediaDevices.getUserMedia({
    audio: true,
    video: {
      ...(id
        ? { deviceId: { exact: id } }
        : { facingMode: side ? { exact: side } : { ideal: 'environment' } }),
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      frameRate: { ideal: 30 },
      ...{ resizeMode: { ideal: 'none' } },
    },
  })
}
// Chromium on Android labels sources by index in the Android list. This is a hint, not an optical designation.
async function listRear() {
  if (!navigator.mediaDevices.enumerateDevices) return []
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [])
  return devices
    .flatMap((d) => {
      const match = /^camera(?:2)?\s+(\d+),?\s+facing back$/i.exec(d.label)
      return match && d.kind === 'videoinput' && d.deviceId
        ? [{ id: d.deviceId, index: Number(match[1]) }]
        : []
    })
    .sort((a, b) => a.index - b.index)
}
async function openDevice(side?: 'user' | 'environment', id?: string) {
  const s = await acquire(side, id)
  if (id && s.getVideoTracks()[0]?.getSettings().deviceId !== id) {
    stopTracks(s)
    throw new DOMException('Device mismatch', 'NotFoundError')
  }
  return s
}

export async function acquireCamera(
  cameras: Cameras,
  signal: AbortSignal,
  facing?: 'user' | 'environment',
  preferred?: string
) {
  let rear = cameras.rear ?? (await listRear())
  if (signal.aborted) return
  let target =
    facing === 'user'
      ? cameras.front
      : (preferred ?? cameras.back ?? (rear.length > 1 ? rear[0]?.id : undefined))
  let fallback = cameras.previous
  let acquired: MediaStream | undefined
  let flipFailed = false
  try {
    acquired = await openDevice(facing, target)
    if (signal.aborted) return stopTracks(acquired)
    if (!rear.length && facing !== 'user') {
      // Device names can become available only after permission is granted.
      const close = () => stopTracks(acquired)
      signal.addEventListener('abort', close, { once: true })
      rear = await listRear()
      signal.removeEventListener('abort', close)
      if (signal.aborted) return
      const current = acquired.getVideoTracks()[0]?.getSettings().deviceId
      const primary = rear[0]?.id
      if (
        !target &&
        rear.length > 1 &&
        current &&
        rear.some((d) => d.id === current) &&
        primary &&
        primary !== current
      ) {
        fallback = current
        target = primary
        stopTracks(acquired)
        acquired = await openDevice('environment', target)
      }
    }
  } catch (error) {
    stopTracks(acquired)
    if (
      signal.aborted ||
      (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name))
    )
      throw error
    if (!facing && !target) throw error
    flipFailed = true
    acquired = await openDevice(undefined, fallback === target ? undefined : fallback)
  }
  if (signal.aborted) return stopTracks(acquired)
  cameras.rear = rear
  // Advance past a busy lens only on the next explicit button press.
  const active = acquired.getVideoTracks()[0]?.getSettings().deviceId
  const offset = rear.findIndex((lens) => lens.id === (preferred ?? active)) + 1
  const nextRear = [...rear.slice(offset), ...rear.slice(0, offset)].find(
    (lens) => lens.id !== active
  )?.id
  return { stream: acquired, rear, flipFailed, nextRear }
}
