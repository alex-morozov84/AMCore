import 'client-only'
// Chromium can downscale only the preview while encoding the full sensor frames.
async function checkFrames(
  width: number,
  height: number,
  video: HTMLVideoElement | null,
  signal: AbortSignal
) {
  if (!video?.requestVideoFrameCallback) return true

  return new Promise<boolean>((resolve) => {
    let remaining = 6
    let consecutive = 0
    function cancel() {
      video?.cancelVideoFrameCallback(id)
      resolve(false)
    }
    function check(_: number, frame: VideoFrameCallbackMetadata) {
      const match =
        (frame.width === width && frame.height === height) ||
        (frame.width === height && frame.height === width)
      consecutive = match ? consecutive + 1 : 0
      if (consecutive >= 2 || --remaining === 0) {
        signal.removeEventListener('abort', cancel)
        resolve(consecutive >= 2)
      } else if (video) id = video.requestVideoFrameCallback(check)
    }
    let id = video.requestVideoFrameCallback(check)
    signal.addEventListener('abort', cancel, { once: true })
  })
}

export function sameSize(track: MediaStreamTrack, width: number, height: number) {
  const { width: w, height: h } = track.getSettings()
  return (w === width && h === height) || (w === height && h === width)
}

export async function applyNative(
  track: MediaStreamTrack,
  height: number,
  video: HTMLVideoElement | null,
  signal: AbortSignal
) {
  const width = Math.round((height * 16) / 9)
  await track.applyConstraints({
    width: { exact: width },
    height: { exact: height },
    frameRate: { ideal: 30 },
    ...((
      track.getCapabilities?.() as (MediaTrackCapabilities & { resizeMode?: string[] }) | undefined
    )?.resizeMode?.includes('none')
      ? { resizeMode: { exact: 'none' } }
      : {}),
  })
  return (
    !signal.aborted &&
    sameSize(track, width, height) &&
    (await checkFrames(width, height, video, signal))
  )
}
