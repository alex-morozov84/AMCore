import 'client-only'
async function sourceProbe(track: MediaStreamTrack, signal: AbortSignal) {
  if (track.muted || track.readyState !== 'live') return 'trackStall'
  const Processor = (
    window as Window & {
      MediaStreamTrackProcessor?: new (options: {
        track: MediaStreamTrack
        maxBufferSize: number
      }) => { readable: ReadableStream<VideoFrame> }
    }
  ).MediaStreamTrackProcessor
  if (!Processor) return 'stalled'
  let reader: ReadableStreamDefaultReader<VideoFrame> | undefined, timer: number | undefined
  try {
    const frames = new Processor({ track, maxBufferSize: 1 }).readable.getReader()
    reader = frames
    let first: number | undefined
    const seen = (async () => {
      while (!signal.aborted) {
        const { value } = await frames.read()
        if (!value) return false
        const timestamp = value.timestamp
        value.close()
        if (first !== undefined && timestamp > first) return true
        first = timestamp
      }
      return false
    })()
    const expired = new Promise<boolean>((resolve) => {
      timer = window.setTimeout(() => resolve(false), 700)
    })
    return (await Promise.race([seen, expired]))
      ? 'displayStall'
      : first === undefined
        ? 'trackStall'
        : 'stalled'
  } catch {
    return 'stalled'
  } finally {
    window.clearTimeout(timer)
    void reader?.cancel().catch(() => {})
  }
}

export function watchPreview(
  video: HTMLVideoElement,
  track: MediaStreamTrack,
  signal: AbortSignal,
  active: () => boolean,
  busy: () => boolean,
  notify: (health?: 'waitingFrames' | 'checking') => void,
  fail: (reason: 'stalled' | 'trackStall' | 'displayStall') => void
) {
  if (!video.requestVideoFrameCallback) return () => true
  const live = () => !signal.aborted && active() && !document.hidden
  let lastFrame = performance.now(),
    count = 0,
    stalls = 0,
    probing = false
  let deadline: number | undefined
  let lastTimestamp = -1,
    lastPresented = -1
  notify('waitingFrames')
  function frame(_: number, meta: VideoFrameCallbackMetadata) {
    if (signal.aborted || !active()) return
    // WebKit can keep mediaTime at zero on a live camera stream.
    if (
      meta.mediaTime !== lastTimestamp ||
      (meta.mediaTime === 0 && meta.presentedFrames !== lastPresented)
    ) {
      lastTimestamp = meta.mediaTime
      lastPresented = meta.presentedFrames
      count++
      lastFrame = performance.now()
      if (count === 2 && !probing) notify()
    }
    token = video.requestVideoFrameCallback(frame)
  }
  let token = video.requestVideoFrameCallback(frame)
  async function tick() {
    if (!live() || probing) return
    const now = performance.now()
    if (busy()) {
      lastFrame = now
      return
    }
    if (now - lastFrame < 950) return
    probing = true
    notify('checking')
    const reason = await sourceProbe(track, signal)
    if (!live()) return
    if (lastFrame > now) {
      probing = false
      notify()
      return
    }
    if (reason === 'trackStall' || stalls > 0) return fail(reason)
    stalls++
    video.cancelVideoFrameCallback(token)
    video.pause()
    video.srcObject = null
    video.srcObject = new MediaStream([track])
    deadline = window.setTimeout(() => fail(reason), 3000)
    try {
      await video.play()
    } catch {
      if (live()) fail(reason)
      return
    }
    if (!live()) return
    window.clearTimeout(deadline)
    lastFrame = performance.now()
    count = 0
    lastPresented = -1
    lastTimestamp = -1
    probing = false
    notify('waitingFrames')
    token = video.requestVideoFrameCallback(frame)
  }
  const interval = window.setInterval(() => void tick(), 200)
  signal.addEventListener(
    'abort',
    () => {
      window.clearTimeout(deadline)
      window.clearInterval(interval)
      video.cancelVideoFrameCallback(token)
    },
    { once: true }
  )
  return () => performance.now() - lastFrame <= 950
}
