# Account menu, profile and avatar

The product shell shows the signed-in person in the header: a menu with their avatar and name
(email when there is no name), a **Profile** item that opens a dialog, **Account time** and **Log out**. The profile
dialog shows name and email read-only and lets the person upload, replace or remove a photo. Every
block is built from a public headless operation, so a downstream can move, restyle or replace it.

## Blocks and ownership

| Layer                   | Block                                     | Responsibility                                                                                                                                                                                                                |
| ----------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `entities/user`         | `useCurrentUser`, **`useAvatarEditor`**   | Headless data and operations: `upload(file)`, `remove()`, pending, structured error, outcome. No UI, redirect or toast                                                                                                        |
| `entities/user`         | `UserAvatar`                              | Image or initials presentation (`sm`, `md`, `lg`, `xl`); the image is shown as stored (`next/image` `unoptimized`). `decorative` draws the initials with CSS and gives the image an empty alt, for use next to a visible name |
| `features/avatar-edit`  | `AvatarEditor` (ready)                    | File picker with format and automatic resizing hints, confirmed removal, messages by outcome                                                                                                                                  |
| `widgets/account-menu`  | `AccountMenu`, `ProfileDialog` (ready)    | Menu and controlled dialog; the dialog has no trigger of its own and closes when the signed-in user changes. The trigger's accessible name is the visible name plus "Account menu" (WCAG 2.5.3)                               |
| `widgets/app-shell`     | `headerEnd` slot                          | The shell renders whatever the application passes; it never imports the account blocks                                                                                                                                        |
| Application composition | `OrganizationAccessFrame` and its callers | The frame supplies `<AccountMenu />` by default; product administration passes its own header through `headerEnd`                                                                                                             |

The header holds the locale switcher next to the account menu. Product administration
places its website link in the sidebar footer. **Log out is in the account menu**: if you
remove the menu, use `useLogout` from `@/features/auth-logout`. Capture
`const session = data?.contextSession` from `useCurrentUser()` at the click.
Disable the control without that binding or while a request is pending.
Pass the binding to `logout.mutate(session)`. A missing binding with an active
session returns HTTP 400. For a product prompt, follow the `useRequestedLogout`
call in `AccountMenu` and pass the same binding to the guard and mutation.

## The headless operation

```ts
import { useAvatarEditor } from '@/entities/user'

const editor = useAvatarEditor()
// editor.user, editor.avatarUrl, editor.status ('idle' | 'pending' | 'error'),
// editor.action, editor.error, editor.outcome, editor.isPending
const outcome = await editor.upload(file) // or editor.remove()
```

Every call returns one outcome, also kept in `editor.outcome`:

| Outcome                                           | Meaning                                                                                                                                                                                        | What a UI does                                       |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `committed`                                       | The server stored or removed the avatar; the cached user already has the new `avatarUrl`                                                                                                       | Show success                                         |
| `rejected` (`too_large`, `invalid_type`, `other`) | Refused (by the pre-check or by the server); nothing changed                                                                                                                                   | Show the reason; `other` takes `ApiErrorAlert`       |
| `busy`                                            | Another avatar change is running, in this editor or on the server (another tab or device; `503`/`429`)                                                                                         | Ask the person to retry shortly                      |
| `unknown`                                         | Network loss or a server error: the change may or may not have happened. The hook invalidates the current-user Query to request a reread; that read may fail or observe a still-running change | Say the result is not confirmed; never retry blindly |
| `retired`                                         | The captured session changed while the request was in flight; the result was dropped                                                                                                           | Nothing: the new identity's state was not touched    |

A result that arrives after the captured session changes never writes state or cache
for the replacement session, including another login to the same account.
An unknown result remains unknown even after a read: it neither confirms completion
nor proves rollback. Retain the uncertainty and do not automatically resend upload/remove. The
pre-check uses `AVATAR_LIMITS` (2 MiB; JPEG, PNG or WebP) only to save a round trip; the server
re-checks the real bytes. The editor uses the HTTP status and stable image error codes to select a localized message.
See [photo selection and preparation](../frontend/photo-attachments.md) for the ready editor's
browser limits and a replacement view. Calling the hook directly skips image preparation.

## Place or replace the menu

For the personal dashboard, change the `DashboardHeader` export in
`apps/web/src/_app/site-account-menu/index.ts`. Export a product component
that renders `<AccountMenu settingsHref="/settings" />` from `@/widgets/account-menu`.
Provide that route. The localized Settings link replaces the profile dialog.
Omit the prop to restore Profile. Keep `ProductAdminHeader` and its staff actions.

For a shared identity change, edit `widgets/account-menu/ui/account-identity.tsx`.
Both menus use its name, email and action class. For a site-only identity,
use a separate dashboard component with `useCurrentUser` and `useAvatarEditor`.
Keep the trigger accessible, reserve its width and include `TimeMenu` in the dropdown.
The starter supplies `account.settings` and `accountMfa.reloadSettings` in English
and Russian. Add both keys to every extra core catalogue, including disabled
languages. Check catalogue parity. Put product labels in the product catalogues.
Select missing client namespaces once at the owning server boundary.

### Upgrade a custom header

`OrganizationAccessFrame` now always supplies `PortalSessionBoundary` and
`PortalTime`, including with a custom `headerEnd`. Remove duplicate providers
in the same update. Set `sessionLoginHref` for the intended login destination.
If your shell owns a different session model, compose `AppShell` directly
with your session check, one time provider and the required client messages.
Keep the page admission check. A header cannot authorize a page.

Check both languages, narrow screens, keyboard focus, time choice and active links.
On a shared path, sign-out ends the shared session. On a separate staff host,
check independent logins and sign-out. Verify one session check per intended
trigger, including return to the tab, and the correct login URL.
To roll back, restore the previous frame, providers, header and guard together.

### Ask before a voluntary sign-out

1. In a client component, pass `requestLogout` and `logoutDisabled` to the personal
   menu and render the product dialog alongside it. In `_app/account-security`,
   return the same guard's request, blocked state and dialog as `request`, `blocked`
   and `feedback` from `ui/personal-logout.ts`. Supply missing translations in
   `server/personal-logout-messages.tsx`.
2. The request receives `(proceed, expected, current)`. Bind the draft to its owner
   and the expected session. Block further starts while deciding. On cancellation,
   drop the continuation. Keep the form, files and session. On confirmation, check
   `current()` after the last wait immediately before any deletion. Reject stale
   dialogs after navigation, session changes or a new authentication flow.
3. Call `proceed()` once. It rechecks the attempt and session. Deletion and
   sign-out are separate operations. Explain irreversible loss before confirmation.
   If a reply is lost, check the session and remaining data before retrying.
   Test cancellation, double confirmation and a user switch during the request.

If the header survives navigation, reset the guard, dialog and menu together
when the page changes. Key that group by pathname and any query parameter
that starts a new flow. Keep owner synchronization outside the keyed group.

A late sign-out response must leave a replacement session's cache, tabs and
current page intact. A new login by the same person also replaces the session.
If the old security screen is still waiting, reload settings with the button
to read the current session. Check that the old account details have disappeared.

Keep forced sign-in, expired sessions, active MFA cancellation, staff and Console
outside the product prompt. Restore the product safeguard before rolling back.

### Place the time choice

To move the existing control, render `TimeMenu` from `@/features/time-mode`
inside a dropdown under the same `PortalTime` provider.

For a settings page or sidebar, build your own radio group with `useTimeZone()`
from `@/shared/lib/console-time-zone`. Read `mode` when `ready`. Disable changes
when `setMode` is absent and local time when `browserZone` is missing.
Call `setMode?.('utc', onSaved)` or `setMode?.('local', onSaved)` from the choice
handler. `onSaved: () => void` runs after confirmation. Show the selected option
only when ready. Keep UTC available when device zone detection fails and `setMode`
is available. Announce `saving`, offer `refresh?.()` for `failed`, `unknown` or
`unavailable` and ask for a reload on `changed`. Keep `timeMode` messages available.
While `retryAt` is in the future, show the retry time and disable retry and save.
A read after a lost response shows the current choice without confirming the write.
The shell checks the device zone on focus and return to a visible tab. The menu
also calls `syncZone?.()` when opened.

If you replace the shell, keep `PortalTime` inside the signed-in session and Query
providers. Check this especially when supplying a custom portal `headerEnd` without
`sessionLoginHref`. [New columns](../frontend/shared-ui-and-shadcn.md#timestamps)
inherit the choice independently of where you place the control.

### Executed custom-UI example

`node scripts/fixtures/account-avatar-headless.mjs` prepares a disposable copy of the repository,
swaps `AccountMenu` for an inline component that uses only `useCurrentUser`, `useAvatarEditor` and
`UserAvatar` (no menu, no dialog, no ready block), adds a real-stack browser test and prints the
command to run it. The test uploads
and removes a photo through the real API and checks that the image loads and the page has no axe
violations.

`AppShell` renders the language switcher itself, next to the `headerEnd` block. A replacement for
`AccountMenu` should reserve its final size while the user loads (a skeleton), so the header does
not jump when the user arrives.

## Where avatars come from

The database stores the avatar's object key; the API computes `avatarUrl` on every response (see
[uploads](../storage/uploads.md)). The browser loads the image from the origin of
`STORAGE_PUBLIC_BASE_URL`, so the web service needs `WEB_PUBLIC_FILES_ORIGIN` set to that origin
(see [browser security and CSP](../frontend/browser-security-and-csp.md#public-files-avatars)).

## Acceptance checklist

- The menu and dialog work with keyboard only; Escape closes the dialog and focus returns to the
  menu button.
- Narrow screens show only the avatar on the menu button; the menu still opens.
- A wrong type, an oversized file, a busy server and an unknown result each show a clear message.
- The avatar image loads without a CSP violation from the configured public files origin.
- Log out works from the menu; no other logout control remains in the product shell.
- The fixture above runs green after any change to the shared operation.

For shared path login versus independent staff-host login and logout, see
[placement and sessions](placement-and-sessions.md). Avatar files can use a separate
API origin; configure its CSP public-files origin and valid TLS.
