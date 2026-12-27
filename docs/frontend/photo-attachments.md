# Choose files and take photos

Use [FilePicker](../../apps/web/src/shared/ui/file-picker.tsx) inside a Client Component.
It returns a nonempty batch of files. Your form decides whether to keep them in a draft
or send them immediately. The picker needs no account, profile or upload endpoint.

For moving images see [Attach a video from a phone](video-attachments.md).

## Start with a draft

This example uses the standard controls and the application's translatable labels.
It lets a person attach one file. Selecting a file here makes no network request.

```tsx
'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'

import { FilePicker } from '@/shared/ui/file-picker'

export function Receipt() {
  const t = useTranslations('common.files')
  const [file, setFile] = useState<File>()
  return (
    <>
      <FilePicker
        label={t('attach')}
        accept={['image/jpeg', 'image/png', 'image/webp', 'application/pdf']}
        maxBytes={10_000_000}
        maxFiles={file ? 0 : 1}
        camera="environment"
        onFiles={([selected]) => setFile(selected)}
      />
      {file && (
        <button type="button" onClick={() => setFile(undefined)}>
          {t('remove')} {file.name}
        </button>
      )}
    </>
  )
}
```

Pass exact MIME types your endpoint accepts. The picker checks the browser's reported
type and the size of each file. A missing type fails the check. The server must check
actual content, size, ownership and count independently. For multiple attachments,
subtract saved files and pending additions from the available slots. With no slots
left, disable intake and keep removal available. An invalid batch adds nothing.
Removing a draft file frees a slot immediately. For separate API calls, confirm
deletion of a saved file before reusing its slot.

## Choose a source

For a document-only field, omit `camera` and list the accepted document types.
For example, use `accept={['application/pdf']}` for PDF alone. One click opens
the system picker directly. Without an image type, FilePicker skips its source
menu even if a camera preference was set.

| Goal                    | Configuration and fallback                                                                                                                                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Select an existing file | Omit `camera`. Click, press Enter or drop files. The browser may offer additional actions.                                                                                                                                                                                                       |
| Take a picture          | Set `camera="user"` for a selfie or `camera="environment"` for a receipt. Use **Take a photo** when offered. Either request can start with the other camera.                                                                                                                                     |
| Offer both              | With an accepted image type, a camera preference and browser support for `capture`, one button opens a menu. The regular action keeps the full type list. The camera action requests a single image. If capture is unavailable, take a photo in the device camera app and choose the saved file. |

[HTML file input](<https://html.spec.whatwg.org/multipage/input.html#file-upload-state-(type=file)>)
leaves the first window to the browser. [HTML Media Capture](https://www.w3.org/TR/2018/REC-html-media-capture-20180201/)
specifies a direction preference. Support for the attribute does not prove a camera is
available. Keep both inputs mounted through rotation. Open the selected input directly
from the user's action. A browser can change its picker when the types change.
[Chromium's Android implementation](https://chromium.googlesource.com/chromium/src/+/6c34dea74d5b18c51560013605b6fd052d7aafca/ui/android/java/src/org/chromium/ui/base/SelectFileDialog.java#550)
illustrates this distinction. Only include PDF when the product accepts it.

## Replace the view or send files

Run `pnpm --filter web storybook` and open **shared → ui → FilePicker**.
Compare **Attachments** and **Custom Draft** in the
[working examples](../../apps/web/src/shared/ui/file-picker.stories.tsx).
Both keep up to five photos or PDFs locally. Custom Draft exercises rejection and
removal with test files. Reloading clears the draft. Neither example uploads data.

- Return your controls from `render`. Spread `dropProps` on the drop target.
  Bind buttons to `choose` and, when available, `takePhoto`. Honour `disabled`
  and `busy`. Keep keyboard focus visible, restore focus to the trigger after dismissal
  and announce the translated `error`. Your view owns focus. Use a button ref
  and your menu's close handler if needed. The picker clears the native input
  after reading it, so the same file can be selected again. Cancellation adds
  nothing. Keep the form intact after cancellation or refusal.
- With `onReject`, the standard view leaves error display to you. Handle
  `count` (remaining slots), `invalidType` (including detected animation during
  preparation), `tooLarge` (upload limit), `sourceLarge` (processing limits),
  `prepareFailed` (read or conversion), `copyLarge` (output still too large)
  and `failed` (unexpected exception). An exception in `onFiles` can occur
  after a write. Check the saved state before offering a retry.
- For immediate sending, await your operation in `onFiles`. The
  [profile](../../apps/web/src/features/avatar-edit/ui/AvatarEditor.tsx) calls
  [useAvatarEditor](../../apps/web/src/entities/user/model/use-avatar-editor.ts).
  Its [API adapter](../../apps/web/src/shared/api/auth-api.ts) sets the `file` field
  in `FormData` and calls `apiClient.postForm('/auth/me/avatar', form)`. Let the browser
  set the multipart boundary. A completed callback alone cannot confirm storage.
  Show success only for a [committed outcome](../product-admin/account-menu-and-profile.md).
  If the result is uncertain, check the saved state before retrying.
- For a product photo, implement the product's authorized route first. Validate files
  with the [storage upload rules](../storage/uploads.md), associate the stored key with
  the product and clean up failed writes. Change the adapter path and response type.
  For attachments that require a parent ID, save the parent before sending the draft.
- If you replace the picker completely, also handle cancellation, repeated selection
  of the same file, focus, rotation, source availability, drag and drop, batch
  validation and stale callbacks. For session-owned writes capture the session
  before choosing or preparing. Recheck it before sending, even on a new login to
  the same account. See the profile's `onStart` guard.

## Prepare a copy only when the form permits it

By default the picker preserves the file received from the browser. This matters for
receipts and documents. The browser may already have converted the original.
Pass an image policy as the `prepareImage` prop to apply it to any image source.
For a completely custom component call the [same helper](../../apps/web/src/shared/lib/prepare-image.ts)
after checking the type. This example uses the profile's defaults.

```ts
import { prepareImage } from '@/shared/lib/prepare-image'

const policy = {
  sourceBytes: 24 * 1024 * 1024,
  sourcePixels: 40_000_000,
  sourceEdge: 8000,
  maxPixels: 8_000_000,
  maxEdge: 8000,
  targetEdge: 1600,
}

async function preparePhoto(file: File) {
  const result = await prepareImage(file, policy, 2_097_152)
  if (typeof result === 'string') return { error: result }
  return { file: result }
}
```

The first three limits protect the browser before decoding. The helper inspects up
to 1 MiB of header data and rejects unreadable headers and detected animation.
For still JPEG, PNG and WebP files within the final limits it returns the same file.
Otherwise it tries a proportionally scaled copy in the same format, starting at up
to 1600 px on the long side. A failed conversion never authorizes a larger upload.
Check the returned file again against your product contract. Match your policy to
[server limits](../media/configuration.md), particularly `MEDIA_AVATAR_MAX_PIXELS`.
The browser cannot discover a server override automatically.

## Set limits and display file sizes

Use integer bytes in application settings and API contracts. Compare the
actual byte count with the limit before rounding anything for display. If the
form prepares a smaller copy, check the file you will send. Keep any safety
limit on the original separate.

Use decimal units in the interface. Divide by 1,000 per step and format the
number for the active locale. Use kB, MB, GB and TB in English and КБ, МБ,
ГБ and ТБ in Russian. A new 10 MB limit means 10,000,000 bytes.

Preserve existing byte limits. For example, a mixed attachment form that
accepts 10 MiB allows 10,485,760 bytes per file. For a two-decimal maximum,
round down to “up to 10.48 MB” or “до 10,48 МБ”. Show the exact byte count
when the distinction matters. Never use the shortened label for validation.

When automatic resizing is enabled for every photo source, use the same
hint in the default and custom views. Omit the upload limit from the hint
because a larger original may still work.

- English — “JPEG, PNG or WebP. We’ll resize large photos automatically.”
- Russian — “JPEG, PNG или WebP. Большие фотографии уменьшим автоматически”.

Without resizing, remove that promise. If the original exceeds a processing
limit, ask for a smaller original. If decoding fails, suggest another readable
photo. If the prepared copy still exceeds the upload limit, ask for a smaller
photo. In the profile, check the outcome returned by `useAvatarEditor` and
reopen the profile after a refresh to verify the saved photo.

## Observations and repeatable checks

| Device and browser                                  | Source and first window                                                                                                                            | Result                                                                                                                                                                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Galaxy S24 Ultra, Android 17, Chrome 158.0.8127.107 | JPEG, PNG and WebP opened the gallery with or without multiple selection. Adding PDF offered camera or files in both cases.                        | `image/*` alone opened the gallery. Adding `capture="user"` opened the rear camera. This comparison checked the first window only.                                                                             |
| Galaxy S24 Ultra, Android 17, Chrome 158.0.8127.107 | Profile menu → existing photo opened the gallery. Take a photo requested the front camera and opened the rear one. Manual switching was available. | QR opened the preview. With preparation enabled the owner confirmed both paths, persistence after refresh and cancellation without losing the profile. No permission prompt appeared. Denial remains untested. |
| Galaxy S24 Ultra, Android 17, Chrome 158.0.8127.107 | With JPEG, PNG and WebP, both the menu (`capture="user"`) and the separate button (`capture="environment"`) opened the rear camera.                | The user could switch to the front camera. Android Back from the menu's camera preserved the draft text. The test page confirmed the full URL including query and fragment.                                    |
| Mac, Chromium 159.0.8154.6                          | Desktop file dialog and drop target                                                                                                                | PNG persisted after refresh via both paths. Dropping PDF into the avatar control failed as expected.                                                                                                           |
| iPhone 15, Safari (reported iOS 27.2.1)             | Library, camera and files with JPEG, PNG and WebP, with or without PDF and multiple selection. The same choices appeared for `image/*`.            | `capture="user"` opened the front camera. Switching worked both ways. The rear request opened the rear camera. Cancelling preserved the draft text.                                                            |

On the iPhone, the avatar remained after a refresh. A second browser loaded the
256 × 256 WebP derivative. In a separate draft, taking a photo kept the attached
PDF. The received PDF matched the original. This check covered file transfer
without testing a product's mixed-attachment storage. A system photo permission
denial was not observed. Test it separately from rejecting a page's camera request.

For paper documents, the iPhone JPEG went from 4032 × 3024 (2,932,024 bytes)
to 1600 × 1200 (796,103 bytes). On a Galaxy S24 Ultra the JPEG went from
4000 × 3000 (3,376,090 bytes) to 1600 × 1200 (409,158 bytes). Text remained
legible in the inspected crops, with softer edges. Different subjects prevent
ranking the cameras. Photograph paper in even light to avoid screen moiré.

On the Galaxy, the tester preferred one button with a source menu. After taking
a photo in the phone's camera app, the tester selected the same saved photo twice.
Both selections produced smaller copies. The draft survived rotation and return.

The Android build number was not recorded. Before automatic resizing, the camera
file exceeded the upload limit. We did not measure the file saved to the profile.

In a separate local test on the same Galaxy, the browser supplied a portrait
photo (3000 × 4000, 3,211,499 bytes). The profile settings preserved the orientation
and aspect ratio (1200 × 1600, 324,171 bytes). The tester could read
the same small print in both crops, but the copy was visibly blurrier. This
comparison involved no upload. For documents, keep the browser file by default.

The following measurements used a synthetic sheet in desktop Chromium 159.0.8154.6.
All inputs were landscape 4000 × 3000. Their pixel count triggered preparation.
The landscape copies measured 1600 × 1200. The same text remained readable with
softer edges. PNG and WebP retained transparency at the sampled point.

| Type | Browser file, bytes | Prepared copy, bytes | Server                |
| ---- | ------------------: | -------------------: | --------------------- |
| JPEG |              81,232 |               15,103 | Local comparison only |
| PNG  |             245,402 |               44,776 | Local comparison only |
| WebP |              24,764 |                5,192 | Local comparison only |

A separate simulated camera input on the Mac supplied a JPEG of 10,047,478 bytes
(4032 × 3024, EXIF orientation 6). The upright copy was 1200 × 1600 and 1,266,991
bytes. The server returned 201 and the avatar loaded after refresh. These figures
do not measure the Galaxy camera. The server publishes a cropped WebP derivative.

1. Use a test account on an [HTTPS preview](../operations/local-stands.md#handoff-a-preview-with-a-phone-qr).
   Record device, OS build and browser version. Open **Account menu → Profile**.
   Choose **Attach a photo** or **Change photo**. Try a saved image and a new shot separately.
2. Record the first window and the entire path to each source. Compare the plain
   field with one change at a time: multiple selection, an accepted document type,
   then a camera request on images alone. Record the initial lens and any switch.
3. For quality, use one non-sensitive detail under constant lighting. Compare the
   same crop at equal scale. Record type, bytes, dimensions and orientation before
   and after preparation. Keep the original refusal separate from any copy's success.
4. Check the API response, refresh and reopen the profile. Cancel and decline access
   when prompted. Verify the previous photo and unsaved form text survive. If there
   is no permission prompt, record that fact. For a mixed form, reopen both saved
   files through its actual API. A Storybook draft cannot prove persistence.
