# Attach a video from a phone

For short clips in a draft, start with Full HD and let the person review the
recording. For distant detail, low light, specific lenses or long clips, use the
phone's camera app and attach the saved video. Keep the original until the
recipient can play it. For a document or portrait use [photo capture](photo-attachments.md).
A 1080p video frame has only about two million pixels.

## Choose a path

| Need                                              | Use                                                                                          | Trade-off                                                                                 |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Attach an existing clip in a standard AMCore form | [FilePicker](photo-attachments.md) with video MIME types and one slot                        | No camera permission. The system decides which sources appear.                            |
| Record a short clip without leaving a form        | [VideoPicker](../../apps/web/src/shared/ui/video-picker.tsx) on a dedicated HTTPS page       | Requires camera and microphone access and ongoing browser tests. Includes file selection. |
| Change all controls                               | [useVideoRecorder](../../apps/web/src/shared/lib/video-recorder/index.ts) with a custom view | The fork owns focus, feedback, controls and file selection.                               |

A plain `accept="video/*"` field may offer a camera or just a library.
[HTML capture](https://www.w3.org/TR/html-media-capture/) requests a direction.
It cannot set recording quality. On the tested iPhone, **Record Video** inside
the picker and opening the Camera app separately produced different files.

## Connect a draft

1. Decide which formats and byte limits your product can validate and play.
   For a standard AMCore page, use the file-only alternative below.
   AMCore's [response headers](../../apps/web/next.config.ts) deny camera and microphone access.
2. For recording, serve the **whole form** on a dedicated, trusted HTTPS origin.
   Limit that document's Permissions Policy to `camera=(self), microphone=(self)`.
   Allow local preview URLs in its Content Security Policy with `media-src 'self' blob:`.
   Preserve the other restrictions. Leave AMCore's default headers in place.
   Check the actual HTML response after any proxy. A client-side navigation or
   a different component cannot replace the current document's policy.
3. In the server composition, wrap the form in
   `<ClientMessages namespaces={['videoPicker']}>` unless already selected.
   Import it from `@/i18n/client-message-boundary`. The root already supplies
   `common`. See [message selection](i18n-and-errors.md).
4. Mount this client field in the draft. Replace its example limits with the
   contract for your product. The example makes no uploads.

```tsx
'use client'

import { useState } from 'react'

import { VideoPicker } from '@/shared/ui/video-picker'

export function ClipDraft() {
  const [file, setFile] = useState<File>()
  return (
    <>
      <VideoPicker
        accept={['video/mp4', 'video/quicktime', 'video/webm']}
        maxBytes={50_000_000}
        maxSeconds={30}
        onFile={setFile}
      />
      <output>{file?.name}</output>
    </>
  )
}
```

For file selection alone, import `FilePicker` from `@/shared/ui/file-picker`.
Replace the picker above with the following code. Here `label` is a translated
field name supplied by the form. Omit the recording namespace.

```tsx
<FilePicker
  label={label}
  accept={['video/mp4', 'video/quicktime', 'video/webm']}
  maxFiles={1}
  maxBytes={50_000_000}
  onFiles={([file]) => setFile(file)}
/>
```

Choose **Attach video → Record video**, grant both permissions, then record,
stop and play the clip. Check motion and speech through the end. **Attach**
sets the draft file. Closing or retaking discards the unaccepted take.
On refusal, interruption or unsupported recording, choose an existing video.
If a picker returns no file, keep the draft. Cancellation and a failed read
can look alike. A MOV from Safari often reports `video/quicktime`.

The recorder tries supported MP4 and then WebM formats allowed by the form.
It rejects an unexpected output type. The picker checks the reported MIME type and bytes. A rejected replacement
leaves the previous attachment intact. `maxSeconds` stops recording and
defaults to 30. Allow for timer and encoder delays. A 30-second setting
produced a 30.32-second file. For a strict cutoff, stop earlier and check
the final duration. The picker does not validate the duration of a chosen file.
Recorder chunks can arrive late. A clip can exceed the byte limit before the
timer expires. The recorder discards the take when received bytes exceed
the limit. Shorten it or lower the resolution. Validate actual contents,
duration, authorization and size on your server before accepting an upload.
Keep the old attachment until the server confirms the replacement.
The starter provides no video storage, conversion or public sharing in this field.

If a draft belongs to an account, use [the same session guard as FilePicker](photo-attachments.md#replace-the-view-or-send-files).
Pass `onStart` to capture a function that checks whether the account is still
current. Verify authorization again on the server.

## Change the controls

Run `pnpm --filter web storybook` and open **shared → ui → VideoPicker**.
Compare **Standard** with **Inline** in the [example](../../apps/web/src/shared/ui/video-picker.stories.tsx).
Both keep the file in memory. Storybook can show the file path alone if the
browser blocks access to devices.

Use the hook in a Client Component. Pass the same policy as above, without
`onFile`. Follow the [dialog](../../apps/web/src/shared/ui/video-recorder-dialog.tsx)
and [viewfinder](../../apps/web/src/shared/ui/video-viewfinder.tsx) for a complete example.

1. Keep file selection available. If `available` is false, offer only files.
   Call `open()` from a user action. Mount a muted inline video with
   `key={camera.previewKey}` and `ref={camera.previewRef}` during opening,
   preview and recording. Here `camera` is the hook result.
2. In `ready`, wait for `!state.health && !state.switching`. Offer `flip()`,
   `selectRear(id)`, `setResolution(height)` and `setZoom(value)` only when
   applicable. Use the reported rear sources, modes and zoom range. The
   resolution argument is the short side in pixels. If a change fails, check
   the current preview again. A visible camera can still be unavailable.
3. Call `record()`, then `stop()`. Wait through `finishing`. In `review`,
   play `state.url`. Copy `state.file` into the draft on acceptance and call
   `cancel()` to release the preview URL. To retake instead, call `open()` and discard the current take. In `error`, announce the failure and
   offer another attempt or a file. Cancel on dismissal.

The browser decides which physical lenses the page can access. On Android the hook prefers
the lowest numbered recognized rear source unless the user chose another.
[Chromium's label](https://github.com/chromium/chromium/blob/main/media/capture/video/android/java/src/org/chromium/media/VideoCaptureCamera2.java#L1600-L1666)
contains a list index. It cannot certify the primary lens. Manual choice lasts
within the mounted picker. The tested Galaxy exposed two rear sources.
Its 3× and 5× lenses were unavailable as separate sources. Zoom can be digital.
On the iPhone, 0.5× changed the lens. Browser controls may remain visible in
landscape. Turn off orientation lock and check framing before recording.

## Measurements on physical phones

These are individual runs in Safari on iPhone 15 (reported iOS 27.2.1)
and Chrome on Galaxy S24 Ultra. Exact browser builds were not recorded.
Sizes use decimal MB. The clips differ in duration and scene.

| Path                              | iPhone                                                         | Galaxy                                                                                           |
| --------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Plain video field                 | Camera option, MOV H.264 480 × 360, 24 fps, 1.21 MB in 11.25 s | Google Photos opened without a camera action                                                     |
| Field with rear capture           | Direct camera, MOV H.264 480 × 360, 24 fps, 1.15 MB in 10.79 s | Direct camera, MP4 HEVC 1280 × 720 at HD 30, 1920 × 1080 after changing the camera app to FHD 30 |
| Saved video                       | MOV H.264 1920 × 1080, 30 fps, 26.23 MB in 11.37 s             | MP4 HEVC 1920 × 1080, 30 fps, 19.24 MB in 11.25 s                                                |
| Page recording, Full HD           | MP4 AVC/AAC 1920 × 1080, 29–30 fps, 9.80–9.93 MB in 30.32 s    | MP4 AVC/AAC 1920 × 1080, 30 fps, 12.30 MB in 29.97 s                                             |
| Page recording, UHD, 30 s setting | 2160 × 3840, 35.2 MB                                           | 2160 × 3840, 47.3 MB                                                                             |

The iPhone field already returned 480 × 360 before upload in four takes.
Fine print was harder to read than in the library clip. The browser file and
received bytes matched by SHA-256. These tests locate the difference before
transfer but cannot separate capture from system export. The same saved
iPhone take arrived via AirDrop as 12.79 MB HEVC HDR and via Safari as
26.23 MB H.264 SDR. Both kept 341 frames. A larger file need not preserve more detail.

The recorder requests 1080p at 30 fps and targets 2.5 Mbit/s for video.
The measured video rates were about 2.4 and 3.15 Mbit/s respectively.
Three iPhone takes without periodic chunks froze near 15.5 s while audio
continued. Two runs using [MediaRecorder.start(1000)](https://www.w3.org/TR/mediastream-recording/)
kept motion through the end. The interval requests chunks and cannot guarantee
delivery timing. UHD targets 10 Mbit/s. Both UHD clips played locally with
motion and sound. Their codecs and playback on another device remain unverified.

## Check delivery in your fork

1. Record a moving target with small text. Speak near the end. Compare the
   requested constraints, track settings and decoded file. Check rotation.
2. Compare byte count and hash before upload and after download. Inspect
   dimensions, frame timing, audio and codecs in each generated variant.
3. Open the recipient view on each supported device. Check the poster,
   seek, play through the last movement and use the actual sharing path.
   A desktop Chromium check reached the end of four Galaxy HEVC files
   without showing video. Installed Chrome on the same Mac displayed frames.
   If a required player fails, provide a tested compatible derivative.
4. Deny access, cancel, interrupt a take, exceed the byte limit and try
   replacing an attachment. Check draft text, previous file, focus and camera
   release. Repeat after browser updates.
