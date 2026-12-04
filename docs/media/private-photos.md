# Show photos from private storage

For lists and galleries, offer a small copy for each visible photo, a larger copy
when the user opens a photo, and the original for explicit download. Check who
may see the attachment before choosing how to serve it. For public photos, use
sized public copies or responsive Next.js Image. For private photos, generate
copies with MediaService and deliver them through the product's authorized API.

## Choose sizes from the screen

Multiply the displayed size in CSS pixels by the pixel density you want to
support. A 128 CSS pixel list slot at 2× needs up to 256 image pixels. An
800 CSS pixel preview at 2× needs up to 1600 image pixels. Use those limits on
both axes with `fit: 'inside'` and no enlargement. Check portrait and landscape
photos on the actual screen. Measure transferred bytes and check that text is
readable in the preview. Keep the original unchanged for download.

Register a named preset with bounded dimensions and allowed input formats.
Pass `visibility: 'private'` to MediaService. Keep the original and the generated
copies outside the `public/` key namespace. Start with the small variant only.
When a copy is pending or unavailable, show that state. An original can be much
larger and includes the upload's original metadata.

## Request the picture through the user's session

Build relative URLs from the attachment ID and the named variant. On a
signed-in AMCore web page, use the product's existing same-origin API path.
For a product endpoint at `GET /api/v1/attachments/:id/:variant`, the generic
web proxy serves `/api/attachments/:id/:variant`.

```tsx
const photo = `/api/attachments/${encodeURIComponent(attachment.id)}`

// In the list
<Image src={`${photo}/small`} alt={attachment.label} width={128} height={128} unoptimized />

// In the separate photo view
<Image src={`${photo}/medium`} alt={attachment.label} width={800} height={800} unoptimized />
<a href={`${photo}/original`}>{downloadLabel}</a>
```

Use the photo's aspect ratio or a layout box that fits the image. Mount the
preview when the user opens it. The browser sends the product session and
binding cookies with these same-origin requests. The web proxy validates the
session and supplies the access token upstream. Image uses `unoptimized` so
the browser requests the prepared copy directly with its cookies.

At the API, authenticate every request. Resolve the attachment within the
current user's product scope and require a ready record. Then select the key
for the exact allowed variant and stream it with StorageDownloadService.
Keep storage keys on the server. Return `Cache-Control: private, no-store`
and an attachment disposition for original downloads. A direct request by
another user must fail before the API opens a storage stream. Follow the
[server request boundary](../frontend/api-consumption.md#server-request-boundary)
when the product needs a dedicated proxy.

## Create and remove the attachment

Assign a unique version and record the original key and the expected copy
keys before writing. Derive the copy keys from the same preset and version
used by MediaService. Publish the attachment only after every write succeeds.

On failed creation or deletion, block reads and use StorageService to delete
the entire key set. If cleanup fails, retain the keys and retry deletion.
Persist that state if cleanup must survive a process restart. A new upload
attempt uses a new version. See [private downloads](../storage/providers.md#private-downloads)
and [batch deletion](../storage/reference.md).

## Run the example

Use Docker, the repository's Node and pnpm versions, and Playwright Chromium.
Apply the [example patch](examples/private-photos/example.patch) to a disposable
worktree of the fork. This adds the preset and fixture to that worktree.

```sh
git worktree add --detach ../private-photo-demo HEAD
cd ../private-photo-demo
git apply --check docs/media/examples/private-photos/example.patch
git apply docs/media/examples/private-photos/example.patch
pnpm install --frozen-lockfile
pnpm --filter web exec playwright install chromium
node docs/media/examples/private-photos/run.mjs
```

The runner uses disposable Postgres, Redis and closed SeaweedFS containers.
It creates two test accounts through the AMCore API. The browser test supplies
each account's API access token on loopback requests to the fixture. The fork
page above instead uses the existing cookie session through the web proxy.

A passing run confirms that Chromium renders both copies, the list requests
only the small copy, and a separate download matches the original bytes. It
also verifies refusals for the second user and anonymous S3, removal of all
objects and recovery after the second copy fails to write. The runner stops
the test containers on exit. To discard the patched checkout, return to the
original checkout and remove the disposable worktree when it has no work you
want to keep.
