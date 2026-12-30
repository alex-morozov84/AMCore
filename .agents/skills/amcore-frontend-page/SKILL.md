---
name: amcore-frontend-page
description: Add or redesign an AMCore page, product card or user journey, or change interactions such as editing and saving. Label-only edits and isolated shared primitives use focused web verification.
---

# AMCore frontend pages

Read PROJECT_CONTEXT.md and applicable checkout instructions. For screen changes beyond a
label or isolated spacing fix, apply [amcore-ui-design](../amcore-ui-design/SKILL.md)
before development and before showing the result.

Before displaying or editing instants, read [Account time](../../../docs/frontend/shared-ui-and-shadcn.md#timestamps).
Separate calendar values from instants and verify the same instant across account modes.

When replacing a fork's portal home page, check the [passkey setup suggestion](../../../docs/auth/passkeys.md#keep-the-setup-suggestion-on-your-home-page).
Place it after session admission and verify enabled and disabled behavior if the fork uses it.

For new screens, layout changes and connecting real data, follow
[Loading skeletons](../../../docs/frontend/architecture-and-conventions.md#loading-skeletons)
before editing and verify each wait in the running screen. For searchable
choices or optional fields, start with [Disclosure](../../../docs/frontend/shared-ui-and-shadcn.md#expandable-details)
and the [catalogue example](../../../docs/frontend/shared-ui-and-shadcn.md#try-the-catalogue).

When adding a field or button, use the [shared sizing rule and running example](../../../docs/frontend/shared-ui-and-shadcn.md#put-a-field-and-button-on-the-same-row).
For adjacent controls, check equal visible height and touch targets on narrow
and wide screens.

For photo lists or galleries, propose copies sized to the screen. Check whether
the photos require a user session and follow [Show photos from private storage](../../../docs/media/private-photos.md)
for private variants, per-attachment access and cleanup.

For phone attachments, use [photo capture](../../../docs/frontend/photo-attachments.md) or
[video selection and recording](../../../docs/frontend/video-attachments.md). Check the document permissions and the file fallback before promising in-page recording.

## Redesign or change interactions on an existing page or card

Read [shared UI](../../../docs/frontend/shared-ui-and-shadcn.md),
[theme tokens](../../../docs/frontend/brand-theme-and-tokens.md#token-architecture)
and the [FSD boundaries](../../../docs/frontend/fsd-boundaries-and-guardrails.md).
Reuse existing controls and semantic tokens. Keep the route, FSD slice
and data ownership in place for appearance-only changes. Preserve import
boundaries and use public entry points when adding imports. A label-only edit
uses [focused verification](../../../docs/frontend/testing.md), as does an isolated shared primitive. For portal and panel previews, verify the requested role and open the exact screen QR. Follow the [handoff guide](../../../docs/operations/local-stands.md#handoff-a-preview-with-a-phone-qr).
Keep the [one-time demo link](../../../docs/operations/local-stands.md#open-a-signed-in-preview-on-this-computer) private and separate from the phone QR.

Use [component organization](../../../docs/frontend/architecture-and-conventions.md#component-organization)
before extracting a component. Justify it by independent behavior, state or
reuse. A small private visual piece can stay with its parent. If editing and
saving are part of the request, inspect the current component and its caller
to see where the fields, state and save logic live. Choose whether to keep
the form inside the component or extract it. Either is valid. Briefly explain
the choice using the existing code. Use
[data-patterns](../amcore-data-patterns/SKILL.md) for form state and mutation.

Use the [UX checklist](../../../docs/frontend/ux-checklist.md) and
[runtime verification](../../../docs/frontend/testing.md#dev-workflow-verifying-a-change-at-runtime).
Plan a browser check of the changed view at affected widths and themes. For
editing, include save success, errors and the resulting visible state.

When adding a dialog, menu, or popup, use the shared components so the screen
inherits [Android Back](../../../docs/frontend/shared-ui-and-shadcn.md#android-back-in-a-group-of-popups).
Follow that guide when a custom popup must participate in the same close order.

## Add a route or materially change a journey

Read the [route recipe](../../../docs/frontend/architecture-and-conventions.md#the-recipe--adding-a-route)
and [UI/UX checklist](../../../docs/frontend/ux-checklist.md). For changed Next
routing, rendering or metadata, read the installed Next docs in the [framework checklist](../../../CONTRIBUTING.md#before-submitting-a-pr).

1. Name the user, page purpose and visible result. Choose public or private with
   [indexing guidance](../../../docs/frontend/seo.md). Verify current session and
   domain authority for protected data. Use admin-placement when changing
   administration placement or host sessions.
2. Keep route plumbing thin and compose the page through FSD public entries.
   Keep the server boundary unless an interactive leaf needs a client. Use
   data-patterns for data ownership, forms and mutations.
3. Reuse [shared controls](../../../docs/frontend/shared-ui-and-shadcn.md).
   Apply [localized copy](../../../docs/frontend/i18n-and-errors.md#recipe-add-a-ui-string), accessible semantics, focus and recovery. Check
   [CSP and rendering](../../../docs/frontend/browser-security-and-csp.md)
   when introducing third-party resources or changing the rendering strategy.
   For list search, read the [search overview](../../../docs/frontend/search/README.md)
   before choosing local or URL-backed results. For URL-backed search, read the
   [adapter](../../../docs/frontend/search/url-backed-search.md) and
   [navigation rules](../../../docs/frontend/search/navigation-and-verification.md).
   Preserve canonical view identity, navigation ordering and the native GET fallback
   where required. Use data-patterns for a suggestion picker or browser-owned resource.
   For public pages with search or pagination, inspect the actual response HTML
   and HTTP status codes using the [SEO verification guide](../../../docs/frontend/seo.md).
4. Plan the smallest [runtime checks](../../../docs/frontend/testing.md) for
   the changed journey. Include the affected language, narrow layout and
   keyboard path. Report actual checks and gaps. Obtain separate authority for
   any managed stand or other execution that requires it.
