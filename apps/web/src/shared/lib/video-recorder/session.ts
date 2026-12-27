import { watchPreview } from './preview'
import { applyNative, sameSize } from './resolution'
import { acquireCamera, type Cameras, type Lens, stopTracks } from './source'

import 'client-only'

export type VideoPolicy = {
  accept: readonly string[]
  maxBytes: number
  maxSeconds?: number
}

function zoomRange(track: MediaStreamTrack) {
  return (
    track.getCapabilities?.() as
      (MediaTrackCapabilities & { zoom?: { min: number; max: number; step: number } }) | undefined
  )?.zoom
}
function readZoom(track: MediaStreamTrack) {
  return (track.getSettings() as MediaTrackSettings & { zoom?: number }).zoom
}
type Failure =
  | 'trackStall'
  | 'displayStall'
  | 'stalled'
  | 'denied'
  | 'interrupted'
  | 'unavailable'
  | 'tooLarge'
  | 'invalid'
export type Capture =
  | { phase: 'idle' | 'opening' | 'finishing' }
  | {
      phase: 'ready'
      switching?: boolean
      refused?: boolean
      modes: number[]
      rear: Lens[]
      selected?: string
      nextRear?: string
      front?: boolean
      flipFailed?: boolean
      health?: 'waitingFrames' | 'checking'
      zoom?: number
      range?: { min: number; max: number; step: number }
      zoomFailed: boolean
    }
  | { phase: 'recording'; seconds: number }
  | { phase: 'review'; file: File; url: string }
  | { phase: 'error'; error: Failure }

export function supportedFormat(accept: readonly string[]) {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function' ||
    !navigator.mediaDevices?.getUserMedia
  )
    return
  const policy = (
    document as Document & { featurePolicy?: { allowsFeature(name: string): boolean } }
  ).featurePolicy
  if (policy && (!policy.allowsFeature('camera') || !policy.allowsFeature('microphone'))) return
  return [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ].find((type) => accept.includes(type.split(';')[0]!) && MediaRecorder.isTypeSupported(type))
}

// One attempt owns the device, timers and preview URL, even while the permission prompt is open.
export function videoSession(
  policy: VideoPolicy,
  publish: (state: Capture) => void,
  cameras: Cameras
) {
  const { maxBytes, maxSeconds = 30 } = policy
  const events = new AbortController()
  let stream: MediaStream | undefined
  let preview: HTMLVideoElement | null = null
  let recorder: MediaRecorder | undefined
  let url: string | undefined
  let clock: number | undefined
  let deadline: number | undefined
  let phase: Capture['phase'] = 'idle'
  const parts: Blob[] = []
  let bytes = 0

  function update(state: Capture) {
    phase = state.phase
    publish(state)
  }

  function dispose() {
    events.abort()
    window.clearTimeout(deadline)
    window.clearInterval(clock)
    if (recorder?.state === 'recording') recorder.stop()
    if (preview) {
      preview.pause()
      preview.srcObject = null
    }
    stopTracks(stream)
    if (url) URL.revokeObjectURL(url)
    parts.length = 0
  }

  function fail(error: Failure = 'interrupted') {
    if (events.signal.aborted) return
    dispose()
    update({ phase: 'error', error })
  }

  let rear: Lens[] = []
  let nextRear: string | undefined
  let front = false
  let flipFailed = false
  let modes: number[] = []
  let zoomFailed = false

  let health: 'waitingFrames' | 'checking' | undefined
  let refusedMode = false
  let fresh = () => true
  function ready(refused = refusedMode) {
    refusedMode = refused
    const track = stream!.getVideoTracks()[0]!
    const settings = track.getSettings() as MediaTrackSettings & { zoom?: number }

    const zoom = settings.zoom
    const range = zoomRange(track)
    update({
      phase: 'ready',
      front,
      flipFailed,
      modes,
      rear,
      selected: settings.deviceId,
      nextRear,
      switching,
      refused,
      health,
      zoom,
      range: !front && range && zoom && range.max > range.min ? range : undefined,
      zoomFailed,
    })
  }

  async function connect(element: HTMLVideoElement | null) {
    if (preview && preview !== element) preview.srcObject = null
    preview = element
    if (!element || !stream || events.signal.aborted) return
    try {
      element.srcObject = new MediaStream(stream.getVideoTracks())
      await element.play()
      if (preview !== element || events.signal.aborted || phase !== 'opening') return
      const track = stream.getVideoTracks()[0]!
      front = track.getSettings().facingMode === 'user'
      const settings = track.getSettings()
      cameras.previous = settings.deviceId
      if (front) cameras.front = settings.deviceId
      else cameras.back = settings.deviceId
      const caps = track.getCapabilities?.()
      const max = Math.max(caps?.width?.max ?? 0, caps?.height?.max ?? 0)
      modes = [720, 1080, 2160].filter((h) => !max || max >= Math.round((h * 16) / 9))
      window.clearTimeout(deadline)
      fresh = watchPreview(
        element,
        track,
        events.signal,
        () => preview === element && phase === 'ready',
        () => switching,
        (status) => {
          health = status
          ready()
        },
        fail
      )
      ready()
    } catch {
      if (preview === element) fail('unavailable')
    }
  }

  async function open(facing?: 'user' | 'environment', preferred?: string) {
    if (
      !supportedFormat(policy.accept) ||
      !Number.isSafeInteger(maxSeconds) ||
      maxSeconds < 1 ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1
    )
      return fail('unavailable')
    update({ phase: 'opening' })
    const { signal } = events
    window.addEventListener('pagehide', () => fail(), { signal })
    document.addEventListener(
      'visibilitychange',
      () => {
        // Device discovery may already hold a stream before it resolves.
        if (document.hidden) fail()
      },
      { signal }
    )
    deadline = window.setTimeout(() => fail('unavailable'), facing ? 9000 : 45000)
    if (facing && cameras.previous) {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
      if (signal.aborted || document.hidden) return fail()
    }
    try {
      const result = await acquireCamera(cameras, signal, facing, preferred)
      if (!result) return
      if (signal.aborted) return stopTracks(result.stream)
      stream = result.stream
      rear = result.rear
      nextRear = result.nextRear
      flipFailed = result.flipFailed
      if (document.hidden || !stream.getAudioTracks().length || !stream.getVideoTracks().length)
        return fail()
      for (const track of stream.getTracks()) {
        track.addEventListener('ended', () => fail(), { signal })
        track.addEventListener(
          'mute',
          () => {
            if (phase === 'recording') fail()
          },
          { signal }
        )
      }
      await connect(preview)
    } catch (e) {
      fail(e instanceof DOMException && e.name === 'NotAllowedError' ? 'denied' : 'unavailable')
    }
  }

  let switching = false
  async function setResolution(height: number) {
    const track = stream?.getVideoTracks()[0]
    if (
      health === 'checking' ||
      !track ||
      !modes.includes(height) ||
      phase !== 'ready' ||
      switching ||
      zoomBusy ||
      events.signal.aborted
    )
      return
    const { width: w = 0, height: h = 0 } = track.getSettings()
    if (!w || !h) return
    switching = true
    refusedMode = false
    flipFailed = false
    zoomFailed = false
    ready()
    deadline = window.setTimeout(() => fail(), 8000)
    let accepted = false
    try {
      accepted = await applyNative(
        track,
        Math.round((height * 16) / 9),
        height,
        preview,
        events.signal
      )
    } catch {
      accepted = false
    }
    if (events.signal.aborted) return
    if (!accepted) {
      modes = modes.filter((n) => n !== height)
      if (!sameSize(track, w, h))
        try {
          if (!(await applyNative(track, Math.max(w, h), Math.min(w, h), preview, events.signal)))
            fail()
        } catch {
          fail()
        }
    }
    switching = false
    window.clearTimeout(deadline)
    if (!events.signal.aborted) ready(!accepted)
  }

  let pendingZoom: number | undefined
  let zoomBusy = false
  async function setZoom(value: number) {
    const track = stream?.getVideoTracks()[0]
    if (
      health === 'checking' ||
      !track ||
      front ||
      phase !== 'ready' ||
      switching ||
      events.signal.aborted ||
      !Number.isFinite(value)
    )
      return
    const range = zoomRange(track)
    if (!range?.max || !(range.max > range.min)) return
    const step = range.step > 0 ? range.step : 0.01
    pendingZoom = Number(
      Math.max(
        range.min,
        Math.min(range.max, range.min + Math.round((value - range.min) / step) * step)
      ).toFixed(4)
    )
    if (zoomBusy) return
    zoomBusy = true
    try {
      while (pendingZoom !== undefined && !events.signal.aborted && phase === 'ready') {
        const target = pendingZoom
        pendingZoom = undefined
        const before = readZoom(track) ?? 1
        if (Math.abs(before - target) < step / 2) continue
        try {
          await track.applyConstraints({
            advanced: [{ zoom: target } as MediaTrackConstraintSet & { zoom: number }],
          })
          if (events.signal.aborted || phase !== 'ready') return
          const actual = readZoom(track)
          zoomFailed =
            actual === undefined ||
            !Number.isFinite(actual) ||
            (Math.abs(actual - before) < 0.001 && Math.abs(actual - target) > step / 2)
        } catch {
          zoomFailed = true
        }
        if (!events.signal.aborted && phase === 'ready') ready()
      }
    } finally {
      zoomBusy = false
    }
  }

  function stop() {
    if (phase !== 'recording' || !recorder) return
    update({ phase: 'finishing' })
    window.clearInterval(clock)
    deadline = window.setTimeout(() => fail(), 8000)
    recorder.stop()
  }

  function finish() {
    if (phase !== 'finishing' || !bytes) return fail('invalid')
    const type = (parts[0]?.type || recorder?.mimeType || '').split(';')[0]!.toLowerCase()
    if (!['video/mp4', 'video/webm'].includes(type) || !policy.accept.includes(type))
      return fail('invalid')
    const file = new File(parts, 'recording.' + type.slice(6), { type })
    dispose()
    url = URL.createObjectURL(file)
    update({ phase: 'review', file, url })
  }

  function record() {
    if (health === 'checking' || health === 'waitingFrames' || !fresh()) return
    if (phase !== 'ready' || !stream || switching || recorder || events.signal.aborted) return
    if (stream.getTracks().some((track) => track.muted || track.readyState !== 'live'))
      return fail()
    try {
      const edge = Math.max(preview?.videoWidth ?? 0, preview?.videoHeight ?? 0)
      const mimeType =
        edge === 3840 &&
        policy.accept.includes('video/mp4') &&
        MediaRecorder.isTypeSupported('video/mp4')
          ? 'video/mp4'
          : supportedFormat(policy.accept)
      if (!mimeType) return fail('unavailable')
      recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: edge === 3840 ? 10_000_000 : edge === 1280 ? 1_500_000 : 2_500_000,
      })
      const { signal } = events
      recorder.addEventListener(
        'dataavailable',
        ({ data }) => {
          bytes += data.size
          if (bytes > maxBytes) return fail('tooLarge')
          if (data.size) parts.push(data)
        },
        { signal }
      )
      recorder.addEventListener('error', () => fail(), { signal })
      recorder.addEventListener('stop', finish, { signal })
      // Periodic chunks avoid long recordings with frozen video on Safari.
      recorder.start(1000)
      const start = performance.now()
      update({ phase: 'recording', seconds: 0 })
      clock = window.setInterval(() => {
        const seconds = Math.floor((performance.now() - start) / 1000)
        if (seconds >= maxSeconds) stop()
        else update({ phase: 'recording', seconds })
      }, 1000)
    } catch {
      fail('unavailable')
    }
  }

  return { open, connect, setResolution, setZoom, record, stop, dispose }
}
