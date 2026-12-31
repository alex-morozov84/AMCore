# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The [release procedure](CONTRIBUTING.md#changelog--releases) explains how to
prepare a release from `[Unreleased]`. Apply upgrade instructions to the
versions they name. For current source-update instructions, see
[Updating a fork](docs/operations/updating-a-fork.md).

## [Unreleased]

## [0.17.0] - 2026-12-31

### Added

- The [fork update comparison](docs/operations/updating-a-fork.md#check-for-losses-during-an-update) provides a numbered checklist for tracking every Review finding against the resolved tree.

- [Use an AI provider on one local preview](docs/operations/stand-ai.md). Forks opt in per product action. Other stands keep their existing settings.

- [Check installed dependencies](docs/operations/fork-update-checks.md) before preparing API tests during a fork update. The guide includes examples for focused results and database upgrades.

- **Before merging**, [follow the target release guide](docs/operations/updating-a-fork.md#update-to-a-selected-release) and save your product’s access rules and browser list. The local comparison now flags the first transfer of access rules for review.

- Agents can send a [one-time sign-in link](docs/operations/local-stands.md#open-a-signed-in-preview-on-this-computer) for a protected demo screen on the preview computer. Phone sign-in stays manual.

- AMCore maintainers can [prepare and verify source releases](docs/operations/releasing-amcore.md) with a local helper.

- Deployment owners can [assign the first platform administrator](docs/auth/rbac.md#assign-the-first-platform-administrator) locally or in Docker with one audited command.

### Fixed

- [Local build queues](docs/operations/local-resources.md) handle temporary SQLite contention without repeating commands. Waiting teams see the blocking operation and recovery steps. Owners can give agents [standing approval](docs/operations/local-resources.md#use-standing-approval-for-your-own-build) across updated forks.
- [Managed stands](docs/operations/local-stands.md#built-images-and-unresolved-builds) wait for an active build on the first local E2E stop and keep images when a container mount cannot be identified.
- [Web registration](docs/auth/email-auth.md#registration) keeps the form language for the account and both emails when the browser uses another language. The form also prevents early submissions from putting credentials in the URL.
- [API E2E](docs/operations/local-stands.md#api-testcontainers) reports failed assertions separately from process and cleanup failures and points to the report.

## [0.16.0] - 2026-12-29

### Added

- Forks can [attach a video or record a short clip](docs/frontend/video-attachments.md) with replaceable camera controls. Recording needs a dedicated HTTPS page. The starter still blocks camera and microphone access.
- Forks can [extract fields from private photos without a chat](docs/ai/photo-analysis.md) using an executable example and record usage in their own transaction with `AiUsageLedgerService.recordTx`. The example is opt-in.

### Changed

- Use pnpm 12.31.0 for frozen installs and container builds.

- Managed stands now [check compatibility before startup](docs/operations/local-stands.md#choose-a-profile) and distinguish a failed phone launch from an abandoned lock. Move custom setup to [product profiles](docs/operations/local-stands.md#connect-a-product-profile). Stop existing previews with the old version and retain their data before switching.

- Products can [replace the dashboard header and guard sign-out](docs/product-admin/account-menu-and-profile.md#place-or-replace-the-menu) and [add an organization panel](docs/product-admin/integration.md#add-a-panel-above-the-organization-overview).
  **Custom headers:** remove duplicate session and time providers when upgrading `OrganizationAccessFrame`. Add `account.settings` and `accountMfa.reloadSettings` to extra locales.
  Move custom staff imports of `ProductAdminHeader` and `ProductAdminSiteLink` to `@/_app/product-admin-header` as described in the [fork update guide](docs/operations/updating-a-fork.md#use-or-move-the-password-form-in-a-fork).
- A late sign-out reply from the menu or security settings no longer clears a new session's cache or redirects the new user.

- Forks can keep HTTP and worker modules, shared exports, OpenAPI expectations and translations in [product files](docs/operations/updating-a-fork.md#preserve-product-registrations).
  **Breaking for forks with extra languages.** Before building, add `apps/web/messages/product/<locale>.json` for each, even if disabled. Use `{}` for an empty file. Check catalogue parity.

- Products can [require current staff access on a separate host and close signup or organization creation](docs/product-admin/placement-and-sessions.md#set-product-access). Starter defaults stay open. Check product restrictions during updates, including clean merges.

- Managed previews share the portal and enabled administration panels on one stand. [Wi-Fi previews](docs/operations/local-stands.md#review-a-preview-from-a-phone-on-the-same-wi-fi) support panel paths and separate hosts. Operator MFA remains required.

- [Account time](docs/operations-console/README.md#display-time-zone) defaults to device local time across the portal, administration and Console. Select UTC again if you used the old browser setting. Apply the user time mode migration before deploying the API, then deploy web. Retain the column on application rollback.

- Product updates include a [local check before building](docs/operations/updating-a-fork.md#check-for-losses-during-an-update) for missing admin routes, direct dependencies and browser cases.
- The included team process explains how to [transfer the next action](docs/contributing/team-workflow.md#transfer-the-next-action), including a review refusal when the reviewer cannot write to the task register.

### Fixed

- The first pull request of a GitHub fork accepts the Russian product description written by the initializer.

- [Browser tests with Lighthouse](docs/frontend/testing.md#ci-evidence-and-admission) can use up to five minutes of audit time on slower runners. Job limits and cleanup reserves stay the same.
- Stand restarts now refuse incompatible saved access settings without deleting data. [Use a new stand](docs/operations/local-stands.md#reuse-data-after-an-update) for snapshots missing these settings.
- [Console summary tests and Lighthouse](docs/frontend/testing.md#lighthouse-audits) respect separate staff hosts, restricted staff access and Console on the site.
- Shared API tests now support products that disable public signup or organization creation. [Test guidance](docs/backend/architecture-and-conventions.md#tests) explains how to verify each restriction.

- OpenAI requests now use `max_completion_tokens` for the configured output limit, including reasoning tokens. Other compatible providers keep `max_tokens`.

- Direct links to Organizations and My API keys on a separate administration host keep the active menu item through hydration.

- A managed local stand or preview can finish its current Docker build during a normal stop. Stand recovery applies a saved build result to the [shared queue](docs/operations/local-resources.md#recover-after-an-interruption). Managed startup no longer triggers an untracked build for a missing image.

## [0.15.0] - 2026-12-21

### Added

- Products can [choose a UI design workflow](docs/frontend/ui-design.md) during setup or later. Standard AMCore remains available without additional tools. The optional Impeccable workflow adds browser comparisons and review steps.

- Teams with custom agent instructions can [connect AMCore checks and previews](docs/amcore.md) without repeating setup. Check the active template when updating.

- [Continue team setup](docs/product-admin/adoption.md#continue-with-an-agent) after initialization and [check administrator sign-in and invitations locally](docs/operations/local-stands.md#practice-team-access) with test mail.

- Optional [Passkeys](docs/auth/passkeys.md) for browser sign-in, registration,
  account recovery, and sensitive-action confirmation.
- Coordinate heavy local builds and tests across AMCore projects with a shared
  user queue and `pnpm resources`. Commands wait during system pressure, including before managed Watch builds and service startup.
- Public UI design guidance, independent scenario checks before owner previews,
  and a template for a fork's design decisions.
- Managed Watch shares API type diagnostics across the API and worker in the standard SWC setup.

### Fixed

- The [local resource queue](docs/operations/local-resources.md#recover-a-stale-group-number)
  drops finished process groups in batches and supports recovery of one stale
  operation without editing SQLite.
- Align [browser session lifetimes](docs/auth/sessions.md#browser-session-lifetimes) across the API and web app. The sign-in form can recover an expired session in the same browser or installed app. An unfinished sign-in can be retired when the user chooses to register.

### Changed

- First-time product setup now explains where to invite staff and how to
  [check team access](docs/product-admin/adoption.md#set-up-and-verify-team-access).
  In chat, describe the product at once or answer one question at a time.
- Use pnpm 12.30.1 for installs with `pnpm install --frozen-lockfile`.

### Updating an existing fork

- **Breaking for forks that deploy API and web separately.** Update both
  services together for browser authentication. Drain both
  services, apply the database migration, then start the matching versions.
  Verify sign-in, refresh and expiry before restoring traffic. Existing browser
  sessions keep their deadlines. After issuing sessions under the new policy,
  recover using a compatible API and web pair that enforces those deadlines.
  Custom sign-in components should use the current browser preparation helper
  and supply one intent. Old in-progress callback attempts start again.
  See [browser session lifetimes](docs/auth/sessions.md#browser-session-lifetimes).

## [0.14.0] - 2026-12-13

### Updating an existing fork

- From v0.13.4, follow [Updating a fork](docs/operations/updating-a-fork.md).
  This update adds no database migrations or required environment variables.
- Use pnpm 12.29.0 for frozen installs. Deploy API and web from the same
  revision. In staging, try changing a password and check that open sessions
  require sign-in again. Check mobile file selection if your fork uses it.
- Existing disclosures keep their default behavior. Set `animated` where your
  product calls for an animated transition.

### Added

- [Searchable selection and optional fields](docs/frontend/shared-ui-and-shadcn.md#expandable-details)
  now include `ComboboxEmpty`, opt-in `Disclosure` animation and a runnable
  catalogue example. User and member skeletons follow the responsive layout.

- [Stand diagnostics](docs/operations/local-stands.md#diagnose-a-slow-or-unavailable-stand)
  show response time and container state. API E2E preparation errors now
  distinguish installation from rebuilding generated files.

- [FilePicker](docs/frontend/photo-attachments.md) supports a custom view, optional
  photo preparation and mixed attachment drafts.

- Change your password in your profile. This ends all browser sessions. Accounts
  without a local password can request a link to create one.

### Changed

- Use pnpm 12.29.0 for frozen installs. The API, migration and web images use
  Node.js 24.24.0. Debian stages apply targeted security updates for glibc
  and, on Bookworm, util-linux.

- The profile accepts dropped photos, offers a source menu on browsers exposing
  camera capture and can resize large still images before upload.

- Default fields and buttons share an input-aware height. Storybook shows a mobile
  form with a swipeable bottom panel, an SVG chart and save feedback.

### Fixed

- The portal and product administration recover from a brief session check
  limit. A longer limit shows when the user can retry.

- Avatar uploads now report excessive dimensions and unsupported images detected
  during inspection as input errors. The previous avatar stays in place.

- Shared browser tests prepare existing accounts and organization access independently of public registration.

## [0.13.4] - 2026-12-07

### Changed

- Use TypeScript 7 for the full web type check.
- Update Storybook to 11.0.2 and refresh the Node.js 24 Alpine web image.

### Fixed

- Improve text contrast when a destructive menu item receives focus.
- Update Next.js to 16.5.0 and use the upstream route fragment fix.
- Managed Wi-Fi portal previews survive terminal closure and can recover the
  same URL and data after an interrupted process.
- Managed stand source copies remain readable to the migrator under `umask 077`.
- Android Back in supported browsers closes the top open shared popup across
  the portal, product administration, and Console. Screens using the updated
  shared components get this behavior automatically.
- Open portal tabs hide previous account data after the standard password form
  confirms sign-in or the account menu confirms sign-out in another tab.

## [0.13.3] - 2026-12-04

### Updating an existing fork

- From v0.13.2, follow [Updating a fork](docs/operations/updating-a-fork.md).
  This update adds no database migrations or required environment variables.
- Deploy API and web from the same revision. If you roll back, return both
  to the previous revision together. Check that the previous configuration
  can read retained uploads, including files added after the update.
- Start product OAuth from a page on the product origin. If an external link
  points directly to the OAuth start endpoint, point it to the product sign-in
  page. Check OAuth and reopen the portal or installed PWA on the updated fork.
- On an existing managed stand, locate uploads you need to keep before the first
  API container replacement. The new storage root is `/app/uploads` on
  `local_storage`. Copy any uploads outside that volume into it and preserve
  their relative paths. Apply this check to unmodified stands too. After
  replacement, open a file uploaded before the update.
  See [Managed stands](docs/operations/local-stands.md).

### Added

- Distinguish connection timeouts and unexpected socket closures in the web
  session vault Redis error log.

- Add a runnable guide for serving private photo thumbnails and previews through
  a user session, with explicit original download and attachment cleanup.

- Show how to capture and restore dated PostgreSQL and closed S3 copies while
  reusing verified bodies for unchanged object versions.

### Fixed

- Show public profile photos over the HTTPS portal on managed Wi-Fi previews.

- Preserve managed stand uploads when auto-update replaces the API container.

- Preserve an existing product web session when the browser or installed PWA
  reopens the portal. The ordinary sign-in form can recover after a lost
  browser binding without clearing site data. Start OAuth authorization from
  the product origin.

- Prepare HTTPS automatically in the Linux startup proof for forks with
  administration panels on separate hosts.

## [0.13.2] - 2026-12-02

### Added

- Document how to attach a fork and both administration panels to an existing
  containerized nginx without replacing its current sites.

### Fixed

- Allow avatar uploads through the portal in the existing nginx example.

- Check PostgreSQL HBA file access before the first single-host Compose start and
  document how to resume an interrupted database setup on the existing volume.

### Changed

- Refresh the API and web base images and update pnpm to 12.26.0.
- Update zlib and Zstandard from Debian security in the API runtime image.
- Guide first-time VPS deployments through file storage, backups and email choices before configuration.

## [0.13.1] - 2026-12-01

### Updating an existing fork

- Verify and merge the release tag using [Updating a fork](docs/operations/updating-a-fork.md).
- If your product has a custom service worker, keep its offline routes,
  assets, and fallback responses when merging `apps/web/public/sw.js`. Keep
  product cache names outside the reserved `amcore-v<digits>` namespace.
  During activation, delete only obsolete caches owned by the worker.
  Resolve each offline fallback from its intended cache. AMCore install
  icons use the current AMCore cache.
- Test activation with caches from the previous product version. Check that
  obsolete owned caches are removed and unrelated caches survive. Disconnect
  the browser and verify that product offline flows and install icons still work.
- This update adds no upstream SQL migrations. For product-owned schemas,
  verify runtime grants using [Database roles](docs/operations/database-role-separation.md).

### Changed

- Update BullMQ and other runtime and development dependencies.
- Open the QR code by default for managed phone previews.
- Clarified product task registration and verified closeout. Strict repository
  setup now enables automatic deletion of merged head branches.

### Fixed

- Preserve product caches when the service worker removes obsolete AMCore caches.
  Offline install icons come from the current AMCore cache.
- Show the regeneration command when the product administration edge check finds stale output.

- Built-in HTML emails declare the language used to render their text.
- Managed HTTPS previews allow development assets from the configured panel hostnames.

## [0.13.0] - 2026-11-30

### Updating an existing fork

- After publication, verify the fetched tag against the full commit SHA in the
  release notes. Merge the verified tag into a product update branch and retain
  its ancestry with a merge commit. Follow [Updating a fork](docs/operations/updating-a-fork.md).
- Keep your product locale and panel settings. Check default and alternate
  locales, invitation registration, and post-sign-in navigation using the
  product's settings. Check the printed HTTPS URLs on a new managed local stand
  if you use custom panel aliases. See [Browser testing](docs/frontend/testing.md)
  and [Local panel hostnames](docs/operations/local-stands.md#local-panel-hostnames).
- If you replaced mandatory browser cases, declare their successors and verify
  them in required CI. See [CI security](docs/operations/ci-security.md#replace-a-mandatory-browser-case-in-a-fork).
- Review custom refresh handling for `503 REFRESH_TRANSACTION_TIMEOUT`. Keep the
  session and avoid automatic retries for that response. Verify that normal
  refresh and Console sign-out still work with the updated API and web app.
  See [Sessions](docs/auth/sessions.md).
- The update from v0.12.1 adds no upstream SQL migrations. Review and validate
  your product's migration history and rollback plan before rollout.

### Added

- Open a managed HTTPS portal preview on a private Wi-Fi network from macOS.

- Declare replacements for mandatory browser cases in product forks and verify each successor in CI.

- Select additional registered site languages and edit their metadata in the product setup wizard.

### Fixed

- Use the configured panel aliases for HTTPS addresses on new local stands.
- Save the invitation registration page language in the new profile.
- Local development images prepare the pnpm executable during the build so
  preview services can start without downloading it.
- Bound waits for shared web Redis records and let operators retry an unconfirmed Console sign-out.
- Explain rate limits and show the server’s wait when available. The own API
  keys page lets users retry the session check from the page.

- Replay completed idempotent responses with an empty stored body.
- Refresh transaction timeouts return a distinct temporary error and preserve the session.
- Web sessions refresh access tokens according to their API-issued expiry.
- Scheduled job failure logs use bounded error codes without exception text.
- Invitation cleanup reports confirmed deletions when a later transaction fails.
- Load-test measurements now reject failed or incomplete container snapshots.
- The fork update example checks the release commit SHA before creating the update branch.

## [0.12.1] - 2026-11-28

### Fixed

- New products can find the latest supported release and verify its source commit
  through the [fork guide](docs/operations/updating-a-fork.md).

### Changed

- Update Next.js to 16.4.6 with the fragment-navigation patch, refresh the Node 24
  API and web image pins, and update pnpm to 12.24.0.
- API and web Redis clients now apply their default five-second queue timeout
  to transactions and pipeline batches before dispatch.

## [0.12.0] - 2026-11-27

This is the first supported AMCore release for starting products and updating forks.
See [Create and update a product from AMCore](docs/operations/updating-a-fork.md).

- Added contributor guidance and an agent skill for reporting product findings to AMCore and turning useful reports into scoped work proposals.

- Product setup can select the included AMCore team workflow or a tracked Markdown file with the team’s own rules. The starter includes task and review examples.

### Added

- Run `pnpm local` from the root for automatic updates. Acceptance previews use the same Watch. The root `pnpm dev` script was removed.

- Initialize a product in English or Russian with `pnpm init:product`. Start the configured product locally with `pnpm local`.

- Add a public contact form protection guide and an opt-in AMCore example.

- Let product owners choose automatic CI coverage and run the full applicable
  checks once on an exact commit without changing their saved mode.

- Add a skill for outside-service status, reviewed checks and inbound webhooks.

- Add a background-work skill for registered asynchronous and database-owned work.

- Add repository task skills for backend modules, authorization, authentication
  integration, admin placement, audit events, deployment, recovery, secret rotation
  and MFA operations.

### Fixed

- Finish the account-security preview after confirming that the demo backup codes were saved.

- Reject source snapshots that pass through linked directories. A failed snapshot preserves the previous copy.

- Require existing PNG destinations in `init:product` and skip identical assets.
  Refuse to apply a plan if a destination changed after the preview.

- Correct the API reference for authentication, request parameters, response schemas,
  and errors. Keep the HTTP contract unchanged.

- Reuse verified PR test results after delivery. Run applicable CI checks for
  unverified pushes, and preserve the selected product workflow during security
  setup.

- Preserve applicable browser checks when products merge AMCore updates that
  change inherited tests for disabled features. Make the affected API tests
  use the product's configured languages.

- Preserve the browser language preference during account registration through the Web API.

- Use product settings for CI test selection and browser fixtures. Discover new
  applicable tests automatically and require their results in the same CI attempt.

- Select a conservative CI subset for independent upstream web changes. Keep all
  browser and Redis checks, preserve required check names, and reject unexpected
  skips or execution through the aggregate gate. Shared, mixed and tooling changes
  retain full execution; product settings and heavy-off remain unsupported here.

- Add an aggregate CI gate covering every main workflow job, including browser
  and Storybook results. Declare it as an additional required check while
  preserving existing checks and the separate live-enforcement rollout.

- Rewrite steps 4 and 5 of the PostgreSQL major-upgrade guide after an end-to-end
  rehearsal (PostgreSQL 16.15 to 18.6): validate the restored data with the matching
  API and worker on a separate validation copy, then restore the same dump into a
  separate cutover database, recreate every database consumer, check readiness and run
  a canary before opening ingress. State what the rehearsal did and did not cover, and
  treat the first application start against the cutover database as the rollback boundary.

- Make the native `pnpm dev` path start web: Turborepo's strict environment mode
  filtered the web-to-API proof key and Redis URL, and `dev` did not build shared first.
  Pass the key, Redis URL and origin settings through, build shared before `dev`, and ship
  `WEB_FRONTEND_CONTEXT_KEY` empty in `.env.example` instead of a usable placeholder, so
  web refuses to start until a generated value is exported. If your `.env` still holds the old
  placeholder, replace it with an empty value or your generated key; otherwise the API accepts
  that public string while web refuses to start.

- Pass the full source commit to the web image build in the deploy template, as the API
  and migrator builds already did, so MFA deployment artifacts from all three images can
  pass preflight. Make the template's placeholder messages state that no job validates staging.

- Extend guarded SDK cleanup admission to the six remaining normal browser CI
  configurations. Require read-only, build-free mail collectors while preserving
  provisioning compatibility and mandatory cleanup on unsafe runners.

- Extend guarded CI SDK cleanup admission to three single-stack staff profiles.
  Preserve disk, inode, readiness and fallback cleanup requirements.

- Share one Redis outage across four isolated Console browser sessions while retaining
  access, privacy and recovery checks. Extend guarded SDK cleanup admission to the
  path-mode staff OAuth lane with unchanged capacity and readiness safeguards.

- Preserve capacity-based SDK cleanup savings across compatible automatic dependency
  updates. Managed API and worker readiness stays explicitly at the existing 0.9
  threshold; small or unknown machines retain cleanup without dependency fingerprints.

- Skip unused SDK deletion only for two browser CI lanes that pass conservative
  disk, inode, storage and configuration admission. Small or unknown machines
  and all other image-building lanes retain the existing cleanup.

- Run standard API suites once through complete CI coverage instead of repeating
  focused and background-work suites in an additional job. Keep full shards,
  supervision, strict aggregate checks and separate extension conformance.

- Preserve Web E2E cleanup and report-transfer reserves after ordinary tests.
  Update dependency contracts for provider safety refusals and dual-format shared builds.

- Testing guidance now distinguishes product behavior, starter checks and real
  dependency boundaries. Email checks verify warning text and CTA targets; refusal
  checks verify unchanged state instead of relying only on response codes.

- Update Next.js to 16.4.5 with its security fixes, retaining the exact-version
  fragment-navigation patch. Refresh Node 24 image pins, pnpm to 12.18.0,
  Stylelint/config-standard to 18/41, jsdom to 31 and pinned security scanners.

- The capability extension example documents API-key protection failures as 503;
  its starter check now includes the OpenAPI test. Member-access unit fixtures
  use built-in capabilities so product additions do not change their truth tables.
  The catalogue API test requires the full declared catalogue, including product additions,
  instead of a fixed list of starter IDs.
  Starter suites have been verified only with default locales and Console settings;
  products using other settings may need to adapt inherited tests and selection.

- **Breaking for products relying on `pnpm test:capability-extension`:** it now
  runs only on the starter. With exactly one canonical `downstream-product` Mode
  line, it warns in the log and step summary and exits successfully without
  tests, and the Script contracts patch probe is skipped too. Action: add
  PostgreSQL access tests for your own modules, as listed in the
  [capability guide](docs/auth/capability-catalogue.md#extend-a-downstream-product).
  Verification: the job shows the warning, and your module tests pass.
  Green `Test` no longer proves the complete new-module path on product code.
  No data impact. To restore the check, change Mode, which is only valid for
  the starter.

- Prisma schema definitions now match the existing migrated database, preventing unrelated
  changes during migration authoring; an API database test checks schema agreement.

- Role-definition forms retain their draft and save acknowledgment through access
  rechecks. The cached editor stays hidden until access is confirmed.

- Lighthouse identity/access probes use out-of-page transport while preserving
  document/session checks. Page-originated authentication failures remain visible.

- Host Console login clears cached queries before MFA, matching the generic login
  form and preventing previous target-session reads from surviving reentry.

- AI hooks now require a user/session owner; read keys retire with that session.
  Run commands and realtime hints refresh the originating run/transcript without
  delaying write acknowledgment. Cancel and stream accept a run/conversation pair;
  `aiKeys.all` is now an owner factory. See the frontend API-consumption guide.

- Notification feed/count, actions and realtime hooks now require a user/session
  owner. Stream hints cancel old reads before refreshing; retired connections and
  late writes cannot refresh a replacement session. Feed key factories now take
  owner arguments; `notificationKeys.all` covers only the capability registry.

- Own API-key revocation refreshes active lists and invalidates previously visited
  filters without waiting for a follow-up read. The exported revoke hook and
  standalone revoke component now require `QueryClientProvider`.

- Own sessions and notification preferences isolate cached data by user and session.
  Late writes cannot update a replacement session's cache. Personal key factories
  and preference hooks now require an owner; `useSessions` exposes a composed result.
  Avatar/locale updates preserve session metadata, and AI creation no longer seeds
  its read cache. See the API-consumption guide for the updated contracts.

- Notification preference saves complete on write acknowledgment without waiting for
  list refresh; a failed refresh remains a read error. Corrected mandatory-channel
  editability guidance and added an ordinary Query/form documentation example.

- Organization invitations and members hydrate their initial lists into TanStack
  Query. Interactive controls wait for their handlers; shared admission stays
  revoked after a known refusal. Invitation conflict recovery remains reachable
  inside the editor, and role forms preserve their draft during access rechecks.

- Invitation transaction proofs ignore unrelated operations while detecting a true
  repeat. CI checkout cleanup no longer inherits an expired admission deadline.
  Browser publication HTTP tests isolate scheduled handoff cleanup, and browser
  E2E jobs use Ubuntu 24.04 instead of the moving `ubuntu-latest` label.

- Weekly lockfile refresh keeps the reviewed Bull Board group together instead of
  updating its API packages independently of the pinned Fastify adapter.

### Removed

- The `pnpm init:project` command and its generated-project test matrix, change selector
  and CI jobs. `pnpm init:product` stays. The CI job "Scaffolding contract (fast)" is replaced
  by "Script contracts" (`pnpm test:scripts`, which runs the repository's tooling tests); the
  two "Scaffolding contract" required checks no longer exist. The last state with the old
  command is the Git tag `scaffolding-final`. Forks created with `init:project` before this
  change are not supported by later AMCore updates.

### Added

- A [fork update contract](docs/operations/updating-a-fork.md) for history-preserving
  product updates, compatibility notices and separate source/database recovery.
  The first supported starting tag has not yet been released. A disposable independent-copy fixture completed hosted and database
  rehearsal; existing old tags gain no support from this guide.
- The shared `amcore-fork-update` agent skill orders the guide's creation and update
  steps and lists where an agent must stop. It adds no rule beyond the guide.
- `setup-repo-security.sh --fork-updates` enables merge commits for initialized
  strict products while preserving their other required checks. A strict product
  setup without the flag stops before changing settings. AMCore stays squash-only.
- Required Script contracts now rejects edits, removal or renaming of SQL migrations
  already present on a PR merge’s first parent. New migrations remain allowed;
  this check does not prove SQL safety or detect object collisions.

- Build settings files replace the removed scaffolding. `packages/shared/src/config/locales.json`
  selects the served locales and the default (for example Russian only, with bare URLs), and
  `packages/shared/src/config/admin-console.json` sets the Operations Console mode (`disabled`,
  `path` or `host`) and its URL segment. A disabled Console answers 404 on every page and
  `/api/console/*` route that handles the request (a method the route does not export can get 405). A host-mode Console edge (Caddy and nginx) is generated from the files
  with `node scripts/render-console-edge.mjs --write`, and the web build fails while it is stale.
  Builds also fail when `packages/shared/dist` is older than the files, and the edge generators
  refuse a wrong settings file before they write anything. Data written under other settings
  keeps working: queued mail, pending AI approvals and saved organization drafts accept any shipped
  locale and read it as the build's default (a Console organization request already submitted is
  never rewritten; it is looked up by its operation ID instead of being sent again, and stays
  saved until its absence is proven), and links
  already written into sent mail keep their old prefix and answer 404 once that prefix is no longer
  served. See [i18n](docs/frontend/i18n-and-errors.md) and
  [Console configuration](docs/operations-console/configuration.md).
- A preview stand with the Console in path mode prepares sign-in for the demo operator in its own
  disposable database; `pnpm stand code --id <id>` prints the current code. Operator multi-factor
  checking stays on. See [local stands](docs/operations/local-stands.md#operator-sign-in-on-a-preview).

### Changed

- Add diagnostic CI selection and source-policy preflight while retaining all existing CI families and protection requirements. Proposed exclusions do not activate conditional execution or downstream heavy-off support.

- Security fixes target the latest published minor only; older minors receive no
  backports. Upgrade to that line for upstream support; manually ported fixes are
  product-owned. See SECURITY.md.

- **Breaking for products importing locale/Console symbols:** shared locale exports now distinguish `CatalogueLocale` (all shipped catalogues; formerly
  `SupportedLocale`) from `SERVED_LOCALES` (languages enabled for this build; formerly
  `SUPPORTED_LOCALES`). Update downstream imports when upgrading. The handwritten web Console
  adapter is now `admin-console-topology.ts`, with `alias` replacing its `slug` property.
  Locale parsing, fallback and Console routing behavior stay the same. Update imports
  before building, then run typecheck and locale/Console tests. This rename needs no
  data migration; revert the source integration if validation fails before deployment.

- A weekly lockfile refresh opens one PR for compatible dependency resolutions,
  preserving existing pins and holds and relying on the required PR checks.
- `PROJECT_CONTEXT.md` no longer holds `i18n_mode`, `base_locale`, `supported_locales`,
  `frontend_storybook`, `frontend_route_progress` and the `admin_console*` fields; the settings
  files above are the single source. `theme_persistence` and
  `initialized_from_amcore_version` stay. New accounts always store an explicit locale.
- Refresh Node.js 24 base images, align pnpm at 12.17.0 across installation and
  Docker preparation, and update the form resolvers to 7.0.1.
- Isolated migrator preparation checks include the workspace's declared dependency
  patches, matching the production Docker build context.
- Dependency updates keep Nest core, common, testing and HTTP adapters in the
  Fastify group. The known incompatible `nestjs-cls` 7.0.2 update is excluded.
- Queue-board preflight refusals retain their closed response with Nest's early
  CORS hook. Express parser comparison fixtures preserve body-size error codes.

- Authentication no longer hangs when Redis is slow or down. Organization-scoped requests
  whose admission needs Redis are refused with a fast `503` `SERVICE_UNAVAILABLE` before the
  handler runs. OAuth steps can answer the same `503` from inside the operation, possibly after
  an account or provider link was saved, so sign-in must start again. The personal user check no
  longer needs Redis because it reads the primary database once per request. The authentication path now has its own supervised
  Redis client that is replaced when it stops answering. The Redis user cache and its
  invalidation calls are removed; old `auth:user:v2:*` entries expire by themselves
  (values within 10 minutes, key sets within 24 hours), so nothing needs flushing.
  An OAuth callback that arrives while Redis stalls is refused fast with a provider error on the sign-in page, creates no session and works again after a restart of the sign-in. Session admission in the web server (vault read, browser-binding check and waiting for a refresh) now has one three-second budget and otherwise answers a temporary `503`; the session vault, its lock (also used by the invitation owner lease) and the refresh run on their own supervised Redis connection. A single refresh owner per session keeps its own budgets; when a rotation cannot be ruled out and its new tokens are not yet published, the owner ends the attempt and tries a bounded delete of the stored session (the response keeps the status of the failing step). While the vault is unavailable, a Console route shows the temporary "unavailable" page instead of `404` to a request that carries any session cookie, even an invented one, so the route's existence is visible during an outage; without a cookie the plain `404` stays, and after recovery absent, invented and non-operator sessions get the `404` again while a `SUPER_ADMIN` regains the Console.

### Added

- Production Lighthouse audit tooling with explicit scenario ownership, individual
  accessibility/resource/indexing policy, route coverage and safe report validation.
  Local indexes and downloadable native HTML make page results readable without code.
  CI lists every expected page independently of owners that produce no result.
  Hosted cost and artifact-transfer admission remain required before CI adoption.

- Operator MFA with authenticator apps, one-use backup login, saved-code setup,
  source-bound code regeneration/app replacement and deployment-owner recovery.
  Browser login uses current generation checks and atomic invitation publication.
  Activation requires a separately approved compatible fleet and explicit CLI
  transition; the default prepared state refuses operator grants.
  Protected provider linking revokes previous sessions and requires a new sign-in.

- Operations Console Overview gathers recorded problems with original observation
  times, qualified missing data and links to their source and recovery guide.
  Optional Grafana dashboard links open the interval around an observation.

- Operations Console user details can send audited verification and password
  recovery mail to the saved address, with confirmation, recent authentication,
  shared recipient limits and recoverable results.

- A reproducible load test for a disposable single-host deployment
  (`scripts/load-test/`, `docker/compose/load-test.yml`): a client-certificate test
  entry with per-visitor synthetic addresses, guarded fixtures, admission checks, the
  reference protocol from Capacity with valid/invalid/overload results, and removal
  checks. See `docs/operations/load-testing.md`.

- CI fails a change that pushes any web page's first-load JavaScript over its
  per-page budget (`pnpm check:route-budgets`, also run in generated scaffold
  variants). The check fails closed when Next's build measurement is incomplete.

- Product-administration adoption guide with shop, CRM/ERP and SaaS recipes,
  clean fork initialization and a cosmic custom interface using public headless operations.

- Telegram reachability check: every worker asks Telegram `getMe` once a minute through
  `TELEGRAM_API_BASE_URL` and reports whether it can reach Telegram and the bot token is
  accepted. The result is the `amcore_telegram_reachability_state` metric with two example
  alerts and a runbook, and the **Telegram** row of the Console Integrations page ("Check
  passed", or the reason). It sends nothing and does not prove message delivery.

- Single-host production guide (`docs/operations/single-host-compose.md`) and a capacity
  page with measured throughput, memory and build requirements for a 2 vCPU / 2 GiB host.
  New Compose overlays: `supervise.yml` (restart policies and bounded logs for locally
  built images), `postgres-tls.yml` (bundled Postgres accepts only TLS connections from
  application roles) and `bff-relay.yml` (fixed web address so the API can trust the
  visitor IP relayed by the web BFF). The guarded system seed now runs from the API image
  (`docker compose --profile seed run --rm system-seed`), without a source checkout on the host.
  `BUILD_NODE_OPTIONS` passes build-only Node options to the image builds.

### Changed

- API key and invitation-accept failure counters are now atomic, so concurrent failed
  attempts are no longer lost. They are plain integers under new `rate:v2:` Redis keys:
  counts start from zero after upgrade, and the old `rate:api_key_fail_*` and
  `rate:invite_accept_fail_*` keys are not read and expire within one hour. When the
  counters cannot be read the API now returns `503` with `SERVICE_UNAVAILABLE` instead of
  treating them as zero; API key requests already failed when Redis was down. The
  `cache-manager`, `@nestjs/cache-manager` and `@keyv/redis` dependencies are removed from
  the API. See `docs/auth/concepts.md#api-key-and-invitation-failure-counters`.

- The Redis client is updated to `@redis/client` 6.3.0 in the API and the web server (Node 20
  or later). Both keep RESP 2 and a 5 s first keepalive probe. A command without its own
  timeout now fails after waiting 5 s to be written during a reconnect; before, it waited
  without limit. Consumers that already set a timeout keep it.
  Commands already sent, `MULTI` batches and total request time are not covered by that limit.
  See `docs/backend/architecture-and-conventions.md`.

- System-role changes commit account security-version advancement and existing
  session revocation with the role and audit. Later cleanup preserves new sign-ins.

- Own-session revocation closes the selected refresh family. Revoking other
  sessions preserves the current family and rejects a changed keep-token before
  mutation. MFA family/browser checks enforce current source authority.

- API keys always use effective system role USER, including keys owned by platform
  operators. Their permissions come from current organization grants intersected
  with scopes; the owner's SUPER_ADMIN role grants no platform or team bypass.

- Welcome-email delivery stops automatic recovery after uncertain provider results, including current Resend429 responses. Conservative policy2 removes provider-clock qualification and adds an offline upgrade procedure. Direct-secret and notification recovery remain separate.

- Client translation payloads contain explicitly selected root, shell and section
  namespaces. Production builds check application source and generated route types;
  separate full typechecks continue to cover tests and authoring configuration.

- Installations use pnpm 12.15, including its registry package-name validation.
  Updated lint parents select Handlebars 4.7.10; email tests use Happy DOM 21
  with CSS and iframe loading disabled by default. API parsing uses the ESM
  content-type 3 package. Node 24 base pins and security CLI pins are refreshed;
  existing installation policies and required CI coverage remain in force.

- The bundled Postgres and Redis publish their ports on `127.0.0.1` by default, like
  `api` and `web` (`POSTGRES_PUBLISH_HOST` / `REDIS_PUBLISH_HOST` widen them). Docker
  publishing bypasses host firewalls, so the old `0.0.0.0` default exposed the fixed
  Postgres login and the password-less Redis on internet-facing hosts. The `restore`
  profile now connects with `MIGRATION_DATABASE_URL` when it is set, because a restore
  drops and recreates objects. The `backup` profile reads `BACKUP_DATABASE_URL` first:
  under role separation the runtime role cannot read Prisma's history table, so
  `setup-roles.sql` gains an optional read-only `amcore_backup` role
  (`pg_read_all_data`).

- The migration image uses a minimal workspace package and the shared root lock,
  with official pnpm bootstrap and a Node24/Debian Trixie base. The API builder
  updates its whole npm distribution. OS and build-tool findings still require
  separate review; the packaging change does not certify an empty vulnerability inventory.

- Public pages are lighter. The Operations Console's translations reach the
  browser only on Console pages (login HTML about 46 % smaller in English and
  50 % in Russian), and the monospace font is no longer preloaded on every page.
- `@amcore/shared` is emitted module by module and declares `"sideEffects": false`,
  so each page bundles only the contracts it imports (login JavaScript about 6 %
  smaller). Shared modules must not run side effects when imported.
- Audit action labels use keys without dots, which removes next-intl
  `INVALID_KEY` errors from development logs; the missing label for accepted
  background-work provider uncertainty was added.

- The custom team example uses an independent crew directory and personnel dossier with separate role, key and membership sections.
- Alerts support optional internal dismissal with an accessible focus destination. Ordinary successful member removal no longer duplicates its toast with a permanent banner.

- Root workspace installs explicitly enforce the strict 24-hour release-age floor
  and refuse registry packages with unknown publication times.
  Ordinary npm Dependabot updates use a three-day cooldown; a trusted controller
  retries eligible failed-install CI runs once after 25 hours.

- External web sign-in completes through a same-origin form with automatic
  continuation and a no-JavaScript Continue button, preserving Strict cookies
  and the validated return page without exposing its code through Referer.

- Product navigation keeps icons and tooltips when collapsed. Working pages fill
  the available width, and product administration places its website link at
  the bottom of the sidebar. Dashboard appears first. Active sessions use the
  shared table surface and a destructive-colored revoke-other-sessions control
  with confirmation.

### Removed

- The `WORKER_CONCURRENCY` environment variable. No code ever read it, so it never
  changed how many jobs a worker runs: each queue processor still takes one job at a
  time. Modules that need parallel work keep their own limits, such as the two
  notification delivery slots per worker. An existing value is ignored and can be deleted.

### Fixed

- Load-test entry removal reuses only existing Caddy resources without reconciling
  database volumes. Reports distinguish unknown revisions from matching commits.
- PostgreSQL idle-pool errors remain handled through adapter disconnect and pool
  teardown, with bounded diagnostics that exclude connection details.

- Restore rehearsal now requires application tables and valid migration history,
  with optional selected-data assertions. Local-file recovery has a guarded
  archive helper and coordinated database/files instructions. Recovery startup
  keeps ordinary workers and public ingress behind validation and key safety.
- Reference load-test preflight preserves the strict native migration TLS override
  while retaining PostgreSQL client verification and disposable-target checks.

- Password reset replaces the form heading after success and removes stale input
  instructions in English and Russian.

- Compose waits for web HTTP readiness before starting a web-facing Caddy proxy.
  Deployment recipes wait for worker and API/web health without rerunning migrations.
- The single-host deployment guide separates strict native-migrator TLS settings
  from application/seed PostgreSQL URLs and preserves the private override during upgrades.
- Compose forwards database, authentication, media and AI runtime settings from
  the environment to backend roles while retaining their defaults and secret boundaries.

- When Redis cannot store the browser session after the API confirmed a registration, the web
  application answers `503` with `REGISTRATION_SIGN_IN_REQUIRED` and the page says to sign in
  later with the same email and password. The API writes the user, first session and
  verification token in one transaction (ordinary and invited signup); only a canonical-email
  conflict answers `EMAIL_ALREADY_EXISTS`. Unknown results remain possible (lost responses,
  errors after the commit). The welcome email stays best-effort without resend. See Capacity,
  "Redis memory".

- Returning to an initial route with a URL fragment preserves the destination
  fragment through a temporary exact-version Next.js16.4.2 cache patch.
  See `docs/frontend/next-route-cache-patch.md` for its scope and removal procedure.

- Password login/step-up preserve aggregate IP failure debt on success and record
  parallel failures atomically. Verified visitor IP selects their budget when
  configured; protection failures return503 without issuing credentials.
- Server-to-API calls share a required-source IP relay and reject automatic
  redirects. Lint diagnoses bypasses in new runtime web source.

- Headless administration examples preserve initialized project choices, replace
  existing mounts and keep unknown results locked until explicit safe recovery.

- Docker E2E runs retain cleanup ownership during the initial source copy and
  replacement allocation, so early interruption no longer loses the allocated stand.

- The API Docker image no longer carries the API package source, tests, Prisma schemas/migrations,
  tool configs or source maps. Test-only modules (`*.testkit.ts`) no longer compile into `dist`.
  CI now checks the image contents.

- Redis health checks no longer report a false `value mismatch` when several probes overlap.
  Each probe now uses its own short-lived key, so `/health`, `/health/startup` and `/health/ready`
  stay up on a healthy Redis. A Redis operation that fails or returns the wrong value still
  reports down.
- Every API request now gets its correlation ID. The middleware that sets it was mounted on the root path only, so request logs, error bodies and audit `requestId` never carried it. Responses return it as `X-Correlation-Id`; a client-supplied value is accepted only as one string of 1–128 characters from `A-Za-z0-9._:-`.
- Email provider log lines no longer include the raw recipient or the subject; the recipient is redacted.

- Role details links retain their visible text in accessible names in both locales.
  Identity lookup buttons also retain their visible email or organization slug.
  Storybook and Playwright use the same axe-core accessibility engine version.

### Added

- Configurable product administration path alias or separate HTTPS hostname,
  with shared website login in path mode and independent staff sessions in host
  mode. Login, recovery, invitation links and OAuth callbacks follow the selected
  frontend; inaccessible pages offer safe list, website and logout recovery.
- The Operations Console has an **Integrations** screen. It lists the outside services the platform uses (email, files, sign-in providers, the queue broker, AI, Telegram) with their setup, the last observation, its age and its scope, and it never starts a check when it is read. **Send test email** sends one fixed message to the operator's own verified address after a confirmation and a recent password check, and reports whether the provider accepted it (a timeout or a reported limit is shown as unknown, never as not sent). Limits: one test per operator per minute, 20 per hour, one at a time. A module registers itself in one composition list to appear on the page: see `docs/backend/integrations.md`. New audit actions `integration.email_test_requested` and `integration.email_test_settled`.
- User details in the Operations Console show password presence and linked account names, with explained links to recorded password confirmations and administrative access changes. See [sign-in setup](docs/operations-console/users.md#understand-sign-in-setup).
- The Operations Console has a **Scheduled jobs** screen. Workers now record the result of each periodic job (nightly cleanups, notification retention, the GeoIP update and the recovery passes) in two new tables, and the screen shows each job's schedule, last result and freshness separately, so a job can be "Partly done" and "Overdue" at once. Daily jobs keep at most 30 finished runs per job, none older than 30 days. Add your own job once to the catalogue with `@ScheduledJob`; a test fails if a raw `@Cron` or `@Interval` bypasses it. Recording is best-effort and bounded: a job never waits for the database to start or to finish, a write starts only when the pool has a free connection, and it needs `DATABASE_POOL_MAX` of at least 2. New read-only API: `GET /admin/background-work/scheduled-jobs` and `.../{jobId}/runs`. No new environment variable. See [Scheduled jobs](docs/operations-console/scheduled-jobs.md) and [Scheduled jobs for developers](docs/backend/scheduled-jobs.md).
- The Operations Console links job, delivery, run and audit request IDs to the log search: **Find in logs** in Background work and Audit opens Grafana with the last 7 days of lines for that ID. It needs the new optional `ADMIN_CONSOLE_LOGS_GRAFANA_URL` (the Grafana of the log-search overlay); without it nothing changes. Audit events now return their `requestId` when it is a well-formed correlation ID. See [Find in logs links](docs/operations-console/configuration.md#find-in-logs-links).

- My API keys settings with personal creation, catalogue scope selection, one-time secret handling, session checks and owner-wide inventory/revocation. Ordinary member issuance remains available through the API and headless hooks.
- A queued job started during a request stores the request's correlation ID, and the worker's log lines for that job carry it with `workId`, `jobId` and `invocationId`. The producer logs `job.enqueued` with a `duplicate` flag. The job envelope gains an optional bounded `correlationId`; release workers before the API (Compose: `up -d --no-deps worker`, then `api web`). Rolling back across this release needs a drain, see [Changing the job envelope](docs/backend/background-work.md#changing-the-job-envelope).
- Opt-in log search for one Docker host: `docker/compose/logs.yml` adds Grafana Alloy, a single-node Loki and an authenticated Grafana on `127.0.0.1` over the `json-file` logs of `api`, `worker` and `web`, so one `correlationId` finds a request and the worker lines of its jobs. Retention is `LOGS_RETENTION_PERIOD` (default 7 days); the collector reads Docker's files read-only and drops every other container's lines. Eight optional alert rules and a runbook cover the pipeline. See [Search application logs](docs/operations/log-search.md).

- A queued job started during a request stores the request's correlation ID, and the worker's log lines for that job carry it with `workId` and `jobId` (idempotent and wake runs add `invocationId`, a queued email does not), and each run ends with one `Job finished` line. The producer logs `job.enqueued` with a `duplicate` flag. The job envelope gains an optional bounded `correlationId`; release workers before the API (Compose: `up -d --no-deps worker`, then `api web`). Rolling back across this release needs a drain, see [Changing the job envelope](docs/backend/background-work.md#changing-the-job-envelope).

- Organization members can be removed through a confirmed ready or custom headless flow, with a permanent API-key warning, membership identity precondition and read-only unknown-result inspection.

- Console Overview has an **External tools** card with links to the metrics, logs and alerts tools an operator configures (`ADMIN_CONSOLE_METRICS_URL`, `ADMIN_CONSOLE_LOGS_URL`, `ADMIN_CONSOLE_ALERTS_URL`) and to the public recovery runbooks. Unset tools are shown as not configured; an unusable value stops the web service at start-up. The Console does not contact the tools or sign in to them.

- Platform operators can invite additional organization administrators, explicitly promote verified members and recover organizations after a cancelled first invitation. Console lists all organizations needing attention, supports multiple administrators, uses recipient dialogs and can clear unsent creation drafts.

- Operator organization creation with first-ADMIN invitations, safe retry and recipient recovery through Console and protected API; production mock email cannot start new B07 invitations.

- Independent self-service organization creation policy, ready/headless creation
  with permanent operation results and safe recovery after a lost response.
  Occupied identifiers have a specific localized explanation; cancelling a rejected
  creation clears its error before reopening the form.
- Trusted initial organization setup through a compiled runner command and
  protected API, with passwordless account preparation, existing mailbox proof,
  atomic first-ADMIN assignment and permanent protection against regrant/recreation.
- Eligible initial-installation Console controls, with selected-recipient confirmation
  and recovery across reloads. Three plain-language steps separate administrator selection,
  organization details and confirmation; the result explains access and offers the next action.
  If the selected account disappears before creation, the operator can explicitly
  choose another recipient while keeping the organization details.
  Platform SUPER_ADMIN bootstrap remains separate.

- Operations Console now shows database-owned AI runs with gated pause/resume,
  cooperative cancellation, one linked text-only retry for proven transient
  failures, and 30-day cleanup of never-started cancelled or expired runs.
  Archived identities preserve owner replay and transcript lineage.
- The web app is closed to search engines by default and ships what a product with public pages
  needs to open them. **Behaviour change:** every proxied page response now carries
  `X-Robots-Tag: noindex, nofollow` unless `WEB_SEO_INDEXING=enabled` and `WEB_SITE_ORIGIN` is set
  and the request `Host` equals that origin; `/api/*` carries the header always, the Console layout
  is `noindex`, and pages are `noindex` by default. New: `buildPageMetadata` (canonical, hreflang, Open Graph,
  Twitter; an optional `query` gives a listing page such as `?page=2` its own canonical while
  filters and sort order stay out of it), the public-page list that feeds `sitemap.xml`,
  `robots.txt`, a JSON-LD component and the guide `docs/frontend/seo.md` (with an online-store
  example). next-intl's hreflang `Link` header is replaced by page
  metadata and sitemap alternates, and Googlebot now receives page metadata in `<head>`. The two
  variables are read at run time, so one image is closed on staging and open in production.

### Changed

- Upgrade the API to Nest 12.2.0 with a coherent Fastify 5.12.7 dependency graph and updated Helmet/multipart plugins.

- BullMQ updates no longer require a manual version approval when all pinned Lua source and compiled hashes remain unchanged. Changed scripts still block worker startup.

- pnpm moves to 12.14.0 across the root manifest, Docker builds, stand installer and the
  migrator installer. The API image now uses plain `pnpm deploy`: the production bundle follows
  the frozen lockfile instead of re-resolving it (409 packages instead of 539, no extra optional
  peers). `engines.pnpm` is `>=12.14.0`. The weekly dependency-freshness report now covers pnpm
  and Node.js, and a test keeps every pnpm pin aligned. pnpm 12 also checks the age of packages
  already in the lockfile, so a frozen install fails until a package is 24 hours old; rerun the
  job later (see the CI security guide).
- Package migrations in an independent non-root Prisma CLI image with an isolated
  frozen dependency graph, version guards, dedicated upkeep and image reports.
  API build-tool security risks remain separate from final-image minimization.

- Storage documentation now has one page per S3-compatible provider with an honest status, a
  testing guide for `storage:check`, troubleshooting, security and migration guides. Yandex
  Object Storage was verified on a real account on 2026-10-15 (`external` and `acl` modes, CORS,
  exposure detection). Publishing a prefix on Yandex needs the bucket public-read flag **and** a
  policy; the earlier example that showed only the policy was wrong and is replaced. A bucket policy
  on Yandex also denies the application account and the web console unless the policy allows them.

- Upgrade backend AI provider integration to AI SDK 7 public structured output.
  **Breaking for provider extensions:** successful structured results cannot be entirely
  `null` or `undefined`; these produce non-retryable `output_validation_failed`.
  Nullable/optional fields remain supported. Available usage receipts remain accountable.
- Pin the Anthropic endpoint through its public provider setting, ignoring ambient endpoint
  configuration. Strengthen auth E2E mocks with actual handler-hit and unexpected-traffic checks.

- API production output now uses ESM through maintained Nest CLI + SWC.
  API build checks types before emission; operator commands and Jest retain
  their supported execution boundaries. See [API build guidance](docs/backend/api-build.md).

- Run unit/Redis and extension checks in isolated parallel CI groups. Keep `Test`
  as a strict aggregate and retain focused API repetitions pending equivalence proof.
  Document how contributors add tests to their CI groups.

- **Breaking:** the database stores the avatar object key, not a URL. `User.avatarUrl` is
  replaced by `User.avatarKey` (migration `20261015120000_user_avatar_key`, no data
  migration: existing users re-upload their avatar). API responses still return
  `avatarUrl`, now computed from the key on every response, so a new
  `STORAGE_PUBLIC_BASE_URL` takes effect without rewriting data. `OAuthUserProfile.avatarUrl`
  is renamed `avatarSourceUrl`. OAuth profile pictures are copied once into own storage after
  account creation or an email link at sign-in (only when the user has no avatar, https allow-listed hosts, no redirects, size and
  time limits) and the provider URL is never stored or sent to a browser.

- **Breaking:** storage public files use a reserved key namespace and an explicit
  delivery mode. Keys under `public/` are public and every other key is private; the
  `visibility` metadata tag is gone. By default (`STORAGE_PUBLIC_DELIVERY=external`)
  the application sends no object ACL, so the S3 driver works on AWS default buckets
  and on providers without object ACLs; `acl` stays an opt-in. A separate public
  bucket (`STORAGE_PUBLIC_BUCKET`) is supported. Avatar derivatives move to
  `public/avatars/{userId}/v-{version}/` and private originals never share a
  publishable prefix. `copy`/`move` cannot cross the namespace. Configuration:
  `STORAGE_PUBLIC_ENDPOINT` and `STORAGE_LOCAL_PUBLIC_BASE_URL` are replaced by
  `STORAGE_PUBLIC_BASE_URL` (URL of the public bucket root, required for `s3`),
  `STORAGE_PRESIGN_ENDPOINT` (a bare S3 API origin used only to sign),
  `STORAGE_PUBLIC_DELIVERY` and `STORAGE_PUBLIC_BUCKET`. See `docs/storage/public-files.md`.

- Add an account menu to the product shell header: avatar and name (email when there is no
  name), **Profile** (a dialog with read-only name and email and photo upload, replace and
  confirmed removal) and **Log out**. The reusable operation is the headless `useAvatarEditor`
  in `entities/user` (outcomes `committed`, `rejected`, `busy`, `unknown`, `retired`; a result
  after the signed-in user changed is dropped). `AppShell` gets a `headerEnd` slot and no longer
  imports the logout button or shows the email in its footer, so a downstream that removes the
  account menu must provide its own logout control. See `docs/product-admin/account-menu-and-profile.md`.

- Show avatars from another origin in the web starter: `WEB_PUBLIC_FILES_ORIGIN` (the origin of
  `STORAGE_PUBLIC_BASE_URL`) is added to the CSP `img-src` and nowhere else, only as one exact
  `https` (or loopback `http`) origin; avatars render with `next/image` `unoptimized`, so no
  `images.remotePatterns` list is needed.

- Add the `api` public delivery mode (`STORAGE_PUBLIC_DELIVERY=api`). The unauthenticated
  `GET /api/v1/storage/public?key=` route now also serves `public/` objects of the `s3`
  driver, reading them with the application's own credentials, so no bucket, ACL, policy or
  CDN has to be public on the provider. The route serves only `public/` keys, honors the
  stored `Cache-Control` (versioned avatars are `immutable`), has its own request limit and
  sets nosniff and sandbox headers. The public-delivery check and `storage:check` verify it
  too, and refuse a private key at the route. `FileMetadata` carries `cacheControl`.

- Add a read-only public-delivery check for the `s3` driver and the operator command
  `storage:check`. After writing two fixed canary objects at start-up, each API process
  reads the public canary anonymously and verifies that the private one is refused,
  without credentials. Results are metrics (`amcore_storage_public_check_state`,
  `amcore_storage_private_exposed`), two alerts and log events; readiness is unchanged.
  The unauthenticated readiness response now reports only a failure class when the
  optional storage check fails, and logs once per change.

- Limit shared declaration-map cleanup to each build’s emitted files, preserving
  the other format’s declarations during overlapping watch rebuilds.

- Replace the deprecated API metrics client with `@prometheus-io/client`0.16.1.
  Keep application metric contracts and Prometheus exposition; runtime defaults
  add event-loop-utilization summary and histogram families.

- API and shared source type checks use the pinned native TypeScript 7 CLI.
  Preserve frontend tooling, SWC emission and shared declaration generation.

- Use Fastify as the API’s sole production HTTP adapter, with native cookies, uploads, streaming and the closed read-only queue-board boundary. Express adapters remain development test controls.

- Lint uses Oxlint 1.87 and ESLint 10 across API, web, shared and root tooling.
  Shared presets expose a paired policy; preserve architecture, Hooks and TypeScript
  checks in ESLint. Keep CSS checks in Stylelint.

- Shared packages build with tsdown instead of tsup. Preserve dual ESM/CommonJS
  output and TypeScript 5.9 declarations; verify built-package contracts and watch mode.

- API unit and E2E tests use SWC instead of ts-jest. Type checking remains
  separate, and email template tests retain Vitest.

- Upgrade the API to NestJS 12 and replace `nestjs-zod` with native request
  schema validation and a typed response seam. Preserve shared Zod contracts,
  response filtering and OpenAPI input/output components. Response validation
  failures use a safe 500 with `INTERNAL_ERROR`.

### Security

- The bundled Caddyfiles and the reference nginx config strip `X-AMCore-Client-Ip`
  toward the API. Before, with the relay enabled and `TRUSTED_WEB_PEERS` covering the
  edge (the former `uniquelocal` example in `.env.example`), a client could send the
  header through the edge and choose its own rate-limit bucket and stored session IP.
  `.env.example` now asks for the exact web address only.

- Update follow-redirects to 1.16.1 to prevent credential header leaks during
  cross-origin redirects (CVE-2026-111755 and CVE-2026-111756).

- Member removal atomically revokes organization keys; rejoining requires new credentials.
  All/remove refuses above 1000 keys, with bounded operator maintenance recovery.

- Upgrade Prisma CLI, client and PostgreSQL adapter to 7.10.1, which selects
  patched deepmerge-ts 8.0.2 for configuration loading. Upgrade OSV-Scanner to
  2.7.0 with a verified binary checksum; retain weekly recursive SARIF reporting
  and failure on scanner errors. Other dependency advisories remain open.
- Remove obsolete Swagger/js-yaml, Prisma/mysql2 and MCP/Hono dependency
  overrides. Use parent-selected js-yaml 5.4.2 and mysql2 3.24.4; retain
  supported Hono node-server 1.19.17 through the ordinary lockfile.

- Restore native JSON prototype/constructor protection and preserve supported request encodings.
  Recognized body-parser failures use 400/413/415 instead of 500; keep true internal failures unchanged.

- Refresh ts-jest's Handlebars dependency to 4.7.10 and SWC CLI's transitive
  HTTP cache semantics to 4.3.0 within their declared ranges.

### Reliability

- Managed stand image cleanup tolerates a vanished unrelated container after confirming its absence; surviving consumers and ambiguous inspection still refuse removal.

- API E2E uses fresh supervised processes, rejects retries and forced exits, and bounds shared cleanup. Full CI coverage uses three shards and attempt-specific artifacts. The tracked main ruleset requires its stable aggregate check; live protection needs separate owner-authorized activation.

### Features

- Organization member API-key inventory with explicit permanent single/all revocation
  and headless integration.

- Operations Console Overview shows the public files check next to the private files
  check: delivery mode, bucket layout and public base URL, a result per state, and a
  destructive banner when private files are reachable anonymously. The Overview API
  response gains `publicDelivery` (no bucket names, endpoints or credentials).

- Notification deliveries use common work control with durable pause, one safe
  lifetime retry grant, pending cancellation, protected cleanup, channel filters
  and bounded attempt history. Unknown provider effects remain protected. Upgrade
  requires stopping all old API roles before migration.

- Shared native disclosures unify expandable details and filters; queue cards show one state-dependent pause/resume action with an icon.

- Registered background work can declare bounded, localized failure reasons and next steps; current failed attempts expose them through the common API and Console, with safe fallback for missing causes.

- Background-work actions use success toasts and modal-only partial/unknown results; audit details show safe command/task identifiers and operator reasons. Selected shared checkboxes follow the selection theme tokens.

- Background-work Console uses page-wide refresh, registration-owned names,
  grouped task details and action results that keep request failures in confirmations.

- Background-work registrations can provide localized operator names and safe
  field labels; native job cards clarify unavailable actions and provider outcomes.

- Background-work bindings separate canonical stored JSON from optional pure
  business normalization; retained versions share typed handler/projection inputs.
- Single versioned background-work registration for managed producers, worker
  bindings, safe diagnostics and policy-eligible administrative control. Ordinary
  business idempotency, provider-window evidence and database-owned transactional
  adapters retain distinct authorities; command intents, receipts and strict audit
  are shared. Queued email freezes requests and protects uncertainty independently
  of broker history. Public compiled image/database-owned recipes remain available
  when the optional frontend is removed.

## [0.11.0] - 2026-10-09

### Reliability

- AI runs freeze executable model identity, recheck live permission before each
  provider call, retain provider retry floors without shortening them, bound
  catalogue fallback physically and account for observed refusals atomically.
  Upgrade requires stopping all API roles; legacy snapshots fail before external I/O.
  Unknown catalogue/diagnostic transaction completion can require process restart.

### Features

- **Member access explanation**: `GET /organizations/:orgId/members/:userId/access` and an **Access** view on the
  Members tab explain what a member can do in the organization and why, from the same rules and decisions the API
  uses to authorize. Built-in operations get an exact decision; every other registered capability is explained by
  what the role settings configure, in independent areas (all, assigned, own, custom) with its limits and the
  reading it needs, and is never presented as proof for one record. A capability can opt out and is then shown as
  not evaluated, never as not allowed. A downstream domain is connected by the documented registration alone; the
  role editor and the Access view list it with no UI code, and a long catalogue gains search, collapsible areas and
  an "only configured" filter. The answer is bounded (roles, links, rules, 600 items, operations, bytes) and fails
  closed with `ROLE_ACCESS_UNAVAILABLE` instead of answering from a partial policy.

- Versioned notification definitions and a single channel registration contract,
  transaction-aware recipient readers, immutable delivery targets and frozen provider
  request bodies across retries. Human-readable extension guides and executable
  downstream registration fixtures cover notifications, AI tools and providers.
- AI approvals show a localized immutable action preview, bind decisions to its
  hash and recheck current domain permissions before disclosure, approval and execution.
  The extension-contract upgrade requires a maintenance stop and preserves uncertain
  effects instead of retrying or reconstructing legacy requests.

- Role-definition **browser transport and headless hooks**: typed same-origin routes for the
  capability catalogue, role list and snapshot, create, save and confirmed delete, with
  `useCapabilityCatalogue`, `useRoleDefinitions`, `useRoleDefinition` and
  `useCreateRoleDefinition` on the shared organization controller (structured
  committed/rejected/unknown/busy/retired outcomes, no automatic replay), plus an executable
  custom-consumer fixture proven on the real stack.

- Organization **role definitions API** (`/organizations/:orgId/role-definitions`): list roles with
  organization-local holder counts, read a role as one atomic snapshot, create an empty custom role,
  save the complete definition (metadata and catalogue presets) in one revision-fenced transaction
  that preserves advanced and DENY rules, and delete a role after confirming holders and pending
  invitations. High-risk (`fullControl`) and self-held changes need explicit acknowledgments, and
  every change is audited transactionally. Bearer-only, TeamAccess and membership required.
  Legacy `/roles` routes keep their contracts but now serialize on the organization, raise the
  revision once, write the same audit events (`org.role_created/updated/deleted`), and removing a
  permission from a role detaches only that role's link. A role-leading index on
  `member_roles(roleId, memberId)` speeds holder counts.

- **Roles tab** for organization administrators: a fourth route-backed organization tab (with one shared
  navigation widget) listing built-in roles apart from custom ones, with search, pages, create, and a role
  page that edits capabilities by area, shows developer-set advanced rules read-only, lists who holds the
  role and what pending invitations use it, and deletes with the affected counts. Edits are a draft fenced
  by the role revision (conflicts never overwrite), full control and own-role changes need confirmation,
  and leaving with unsaved changes asks first. `GET /members` accepts an optional `roleId` and the Members
  tab can be narrowed to one role (`?role=`). Alerts now carry colour in their border and surface and a
  `warning` variant exists. `pnpm stand preview --profile organization-roles` seeds a large reproducible
  dataset for trying it.

- Organization invitation management and explicit recipient consent, complete role
  intent, generation checks and durable operation recovery; replaceable ready UI.
  Existing installations require the controlled upgrade described in the invitation guide.

- Shared password visibility toggle across product and Console authentication forms.

- Organization members and atomic multi-role assignment with reusable headless
  hooks, a responsive ready page, debounced search, optimistic revision checks
  and transactional audit. Shared presentation remains independent of Console.
- Operations Console **Background work**: a read-only screen for background
  queue state. It shows waiting, active, delayed and retained failed jobs, the
  pause flag, a sampled age of the oldest queued job, and distinct empty,
  unavailable and disabled states. It refreshes itself about every 30 seconds
  (pausable, with backoff), never shows job contents, and is served by
  `GET /api/v1/admin/background-work/queues`.
- One code-owned queue inventory drives queue registration, `QueueService`, the
  depth metrics and the Console screen; a guard test fails when ordinary code
  registers or constructs a queue outside it. Priority comments and the queue README now describe BullMQ
  priorities correctly.
- Organization pages accept one application placement for addresses, pagination
  and both product menus; shell-free mount and public product-admin integration
  guides preserve explicit routing and independent headless composition.
- Operations Console **queue board**: the view-only Bull Board opens from Background work
  in a new tab with the Console session alone (no second sign-in, no API token in the
  browser) in path and host mode, with a permanent view-only mark, per-queue links, and
  an honest state when the board is off (how to enable it, only when that cause is
  confirmed). `GET /api/v1/admin/background-work/queues` now reports `board.state` and
  `inBoard`. Every enabled queue (including `ai-runs`) is on the board automatically,
  with job data hidden until a projection is added.

### Added

- Reusable code-owned ordinary platform runtime settings with revision-checked
  atomic audit and API/worker adoption without restart. Overview File storage
  offers compact inline interval editing with Save/Cancel and saving feedback;
  reset remains available through the operator API.

- Implemented-action capability catalogue, validated permission presets and
  selected-organization actor/record access hints. The ready overview now shows
  the verified team-access decision; no role-management page is added.
- Console Overview with automatic API/web build identity, clear per-instance DB,
  JavaScript memory and disk facts, one snapshot completion time and help.
- Independent periodic local/S3-compatible file write/read/delete monitoring,
  stale/failure states and a tested persistent-failure alert with runbook.
- Production local storage with a shared persistent API/worker volume and
  visibility-gated public-copy downloads; corrected unsafe static-serving guidance.

- Product organization cards and a read-only selected overview at
  `/[locale]/organizations`, with ordered session/access revalidation, localized
  skeleton/error states, responsive theme support and independent headless mounts.

- API-verified organization selection with personal JWTs, a safe selected-context
  endpoint, and typed browser/server transport fenced against identity changes.

- Operations Console API-key inventory with safe lifecycle metadata, identity filters,
  single revoke and selected-page bulk revoke with password step-up.

### Fixed

- API Docker images install Debian's patched Perl package instead of retaining
  the vulnerable version bundled in the pinned base image.

- Browser accessibility checks wait for finite visual transitions and loaded fonts
  through one guarded helper, preserving real contrast failures.
- AI runs now execute correctly under load, cancellation, deadlines and crashes.
  Every durable write is fenced by a lease verified with the database clock, so a
  stalled or replaced worker writes nothing; each worker runs at most two runs at a
  time and claims one at a time, so a queued run no longer loses its lease or
  retries while waiting; a cancel is decided under the run lock and can no longer be
  lost to a racing approval; cancel and the run lifetime are checked before every
  provider call and tool start, and the lifetime aborts an in-flight call; a
  cancel, takeover or deadline seen mid-call keeps the call's usage and the tool's
  outcome instead of discarding them. Every run now has an immutable lifetime
  (`AI_RUN_DEADLINE_MS`, default 48 h, including approval waits) and an attempt
  history; the retry budget counts consumed retries, so an approval resume or a
  claim that never started spends none. Replaying a create with the same
  `idempotencyKey` and a different input is now `409 AI_RUN_IDEMPOTENCY_CONFLICT`.
  A side-effecting tool is never repeated after an uncertain outcome: one requested
  action is one durable record, a timeout, crash or unclassified error ends the run
  `tool_effect_unknown`, and tools can throw `AiToolRejectedError` /
  `AiToolRetryableError` to state a certain no-effect failure. **Upgrade requires a
  short maintenance stop of every `web`, `worker` and `all` process before
  migrating** — see Deployment → AI run engine upgrade.
- Keep empty optional backend environment values absent after validation, so
  Compose's unset heap override preserves the default readiness and liveness limits.

- Local storage uses SHA-256 ETags for new uploads and checks object/metadata
  path containment immediately before filesystem reads, preserving existing ETags.

- Console filter reset uses a shared navigation control and avoids starting route
  progress for repeated resets of the current unfiltered page.

- Notification delivery no longer lets a queued row age out its lease while it waits
  behind others: each worker runs at most two deliveries at a time (shared by the wake
  job and the recovery cron), and every attempt is admitted just before its provider
  call — with fresh database time for the lease and, for Telegram, a check that the
  connection is still the same generation, owner, chat and status. An expired,
  reclaimed or revoked attempt makes no provider call.

- A revoked Telegram chat is no longer messaged by a retry. Unlinking, relinking or a
  permanent destination error now cancels every active delivery of the connection,
  including one being processed, and the producer and the unlink/relink/fence paths
  serialize on the connection row, so a late failure of an old link can neither resend
  nor disable a freshly linked one.

- The in-app feed, unread count, mark-read, read-all and archive now share one rule: a
  notification is listed only if it was delivered in-app. Notifications produced for
  external channels only, or while in-app was switched off, no longer appear in the feed
  or its count; pages are filtered before the limit. Mark-read on an archived or
  non-feed id is now a no-op.

- A provider retry delay is kept as the earliest next attempt, also on a notification
  that ran out of attempts, and Resend's `Retry-After` is now honored for notification
  email (other email providers keep the ordinary backoff). A requested delay above 24
  hours is still clamped to 24 hours.

- The Resend SDK no longer prints the raw provider error to the console outside
  production, and the notification dispatcher logs no error text.

- Worker shutdown: the notification dispatcher now stops taking new work, gives
  in-flight deliveries up to 15 seconds to record their result and releases every wait
  on them, before the database is closed; an interrupted transaction rolls back as a
  whole. `PrismaService.registerShutdownBarrier` lets a worker-side drain finish before
  database teardown, and the reference Compose `api` and `worker` services now set
  `stop_grace_period: 30s`.

### Changed

- Refresh Vitest, request-context storage, environment loading and email
  localization dependencies; update the pinned CI security scanners together.

- Managed local stands label the images they build and remove only proved-owned
  images on purge, at the end of every Docker e2e run and in `closeout`, so images
  no longer accumulate on the developer machine. A build whose Docker export is not
  proved finished (a non-zero exit, Ctrl-C, a crash) stays unresolved and blocks
  closeout until it is accepted explicitly with `--accept-unresolved-build`. See
  `docs/operations/local-stands.md`.

- Web E2E runs independent isolated CI lanes with an unchanged fail-closed
  aggregate check and a shared local CI reproduction command.

- Docker image builds keep the pnpm store and metadata cache in shared BuildKit
  cache mounts, so rebuilding after a lockfile, prisma or source change no longer
  re-downloads packages. See `docs/operations/local-stands.md`.

- Advanced permission writes reject unsupported conditions, fields and principal
  templates before saving. Existing valid custom rules remain usable; incompatible
  stored rules fail closed. Numeric DateTime conditions use integer epoch
  milliseconds and are normalized before ability and SQL evaluation.
- Operations Console file storage shows last/next check times, explains S3 request costs and build diagnostics.

- Upgrade API health checks to Terminus 12.1.0, preserving expected-down and
  shutdown responses and exposing fulfilled degraded readiness in Console Overview.

- Generic browser proxy routes for declared organization families are closed for
  every HTTP method. Organization PATCH rejects unknown fields. Direct API keys,
  legacy organization JWTs and membership-checked `/switch` remain supported.

- Console filters share a consistent surface, use custom Select controls and show
  a persistent, labelled display time-zone selector in the header. Standalone
  checkboxes use a shared shadcn control; identity search runs automatically,
  shows empty results explicitly and gives suggestions a pointer cursor.

- API-key revocation destroys verifiers and retains safe metadata until cleanup
  eligibility 30 days after first expiry/revocation; parent Cascade remains. Own lists
  include historical rows with lifecycle status/filter. Cleanup response category
  `expiredApiKeys` is renamed `staleTerminalApiKeys`. Schema cutover requires stopped
  old writers; backup restore must replay revocations or invalidate restored keys.
- **Breaking for `BULL_BOARD_READ_ONLY`:** the variable is removed and ignored whatever its
  value. Bull Board never allowed retry, promote, clean or remove from this release on, and
  no setting adds them. A start with the variable still set logs one
  `bull_board.legacy_read_only_flag_ignored` warning; delete it. Retry, pause and clean from
  the Console are planned as separate audited actions.
- `ENABLE_BULL_BOARD` keeps its meaning (off in production unless set in the API process
  environment, never on the worker); the decision is now one startup snapshot that the
  summary reports, so a value that only `.env` supplies can no longer be reported as on.

### Security

- Refresh patched dependency resolutions and Node 24 image bases, retire redundant
  dependency overrides, and remove fixed Storybook advisory exceptions.

- Bull Board is read-only by construction: read-only adapters, only `GET`/`HEAD` on a
  closed list of paths, a closed projection of every response (no raw payloads, return values,
  failure text, stack traces, logs or flows; only a few reviewed identifiers per queue, and
  nothing for a queue without a projection), every error reduced to a translation key, and its
  own Content-Security-Policy and headers on every answer of the mount, refusals included. The generic product proxy no longer reaches the board.
  A live `SUPER_ADMIN` access token is admitted next to the cookie, checked against the
  signed claim and the current database role on every request.

## [0.10.1] - 2026-09-29

### Added

- Managed isolated local development, prepared account previews and browser-test
  stands with explicit target ownership, loopback ports and scoped cleanup.

- **Operations Console: session viewer and revocation.** A `SUPER_ADMIN` can
  view another user's active sessions from their detail page — device
  (parsed, never a raw user-agent), approximate IP-based location, last
  authenticated/latest-token-issued/expiry timestamps — and revoke one
  session or all of them, gated by step-up re-authentication. Revoking blocks
  future refresh immediately; an already issued access token can remain
  valid until it expires. Approximate location is powered by an optional,
  enabled-by-default local GeoIP database (DB-IP City Lite, MIT `maxmind`
  reader, a daily self-updating job) and shared with the product's own
  Settings → Sessions page, which now also shows a parsed device label and
  location instead of a raw user-agent/bare IP. Every successful admin
  session-list read is itself audited and hidden from Audit browsing by
  default, matching the existing Audit-log read pattern.

### Changed

- Grouped optional Compose overlays and test fixtures under `docker/compose/`
  and `docker/testing/`, retaining the root reference stack.

- Card titles now require an explicit semantic heading level. Console login,
  user and organization details, and Sessions use headings matching their page
  outline without changing their appearance.

### Fixed

- API Testcontainers E2E bootstrap now supplies its own JWT secret in fresh
  checkouts and cleans up owned resources when shared setup fails.

- Organization `/switch` JWTs now expire with their parent, preventing repeated
  exchange from renewing access while retaining membership-checked cross-organization exchange.
- Privileged JWT claims now require primary-role admission before CASL and platform
  bypasses on all authenticated routes; demotion cannot retain privileges through
  cached identity. API-key scopes and Console step-up checks remain unchanged.

- Session rows in Settings and Operations Console remain readable during
  refresh. Destructive buttons and confirmation actions retain text contrast
  in light/dark themes, including hover; Console operator initials use a
  readable foreground on their accent background.

### Security

- Invitation acceptance preserves the issued role intent: deleted roles fail
  closed, legacy null-role pending invitations are revoked by a controlled data
  migration, and concurrent accept/reissue/revoke operations are atomic. Sender
  authorization and exact API-key admission are rechecked under database locks;
  provider failure details cannot expose invitation links in logs.

- Replace ambient organization wildcard defaults with explicit resource/field grants;
  separate full team access administration from limited organization management.
  Enforce actual organization records/response fields and transactional PATCH
  post-state checks. Existing installations require the controlled authorization
  data upgrade; integration team administration needs exact `manage:TeamAccess` scope.

- **Organization permission freshness.** Authorization reads the primary ACL
  version and loads permission misses in a coherent database snapshot, preventing
  stale version refills after role removal. Existing JWTs observe committed changes
  on their next authorization lookup. Upgrade and drain all API instances before
  relying on this guarantee; rollback restores the previous cache limitations.
  `RBAC_ACLV_CACHE_TTL_MS` is deprecated and ignored.

## [0.10.0] - 2026-09-26

### Security

- **BFF credential containment.** Generic browser forwarding now rejects login,
  registration, refresh, step-up, OAuth exchange and organization-switch JWT
  responses, including effective URL aliases. Dedicated authentication handlers,
  direct backend APIs, multipart uploads and SSE remain supported.

### Added

- **Operations Console: user and organization details.** Full, bookmarkable
  pages show safe account and organization facts, roles, and bounded, searchable
  membership lists. User role changes reuse the existing guarded action.
  Inventory and Audit identity links preserve their source view and scroll
  position on return. Detail-to-Audit links select and explain the last 31
  days; Audit keeps the chosen range visible and qualifies empty results.
  Both detail pages include initial and relation-refresh skeletons.

- **Password requirements guidance.** Registration and password-reset forms now
  show the existing length, uppercase Latin letter, and digit requirements
  below the password field in English and Russian before submission.

- **Console-independent search primitives.** Adds a controlled, accessible
  `SearchField` and an authoritative-state-aware debounced draft controller
  for reuse by downstream URL-backed discovery screens even when the optional
  Operations Console is removed. The Console now supplies its URL, sort/page
  and navigation policy through a thin feature adapter; pending drafts cannot
  later undo a sort, pagination or recovery-link navigation.
- **Operations Console: Audit browser.** A live `SUPER_ADMIN` can open recent
  audit events, filter exact actor/action/target/organization IDs and a bounded
  time interval, find current users or organizations by name, copy IDs and
  browse older events with a private cursor. Rows expose only safe coded
  summaries and explicitly present-day identity labels. Every successful
  read is audited before rows are returned; raw metadata and export are not
  exposed. The browser offers a compact table, mobile cards, UTC/local time
  display, user lookup as actor or target, page history, a collapsed mobile
  filter form, multiple action selection, and an explicit option to show
  audit-read events, which are hidden from the default result.

- **Operations Console discovery — backend foundation.** `GET /admin/users`
  and `GET /admin/organizations` accept new optional `search`/`sortBy`/
  `sortOrder` query parameters: case-insensitive literal-contains search
  (Users over name/email, Organizations over name/slug) and stable,
  allowlisted sorting with a deterministic tie-breaker, both operating over
  the full dataset (ADR-082). A request with none of the new parameters is
  unaffected. Backend-only in this change — the Users/Organizations console
  panels do not yet expose search/sort controls in the UI.

- **Operations Console: Users search and sort.** The Users panel now exposes
  the discovery backend above in the UI: a debounced live search box
  (contains match over name/email, no Enter needed) and sortable column
  headers (name, last sign-in, created, updated), both reflected in the
  page's own URL so a result set survives a reload, a bookmark, or sharing
  the link. Distinguishes "no results for your search" from the genuinely
  empty inventory. Introduces a reusable `features/console-discovery` slice
  (a debounce hook, canonical query-string building, sortable column-header
  UI) that future console panels — Organizations next — build on rather than
  reimplementing.

- **Operations Console: Organizations search and sort.** The Organizations
  panel now exposes the same debounced live search (contains match over
  name/slug) and sortable column headers (name, slug, created, updated — all
  four visible columns, unlike Users) as the Users panel, reusing
  `features/console-discovery` as-is. Decomposes the previously single-file
  `OrganizationsPage.tsx` into `OrganizationsTable`/`OrganizationsInventory`/
  `OrganizationsPagination`/`OrganizationsOutOfRange`/`OrganizationsResults`,
  mirroring the Users panel's structure.

- **Operations Console: Users panel.** Adds a read-only, paginated inventory
  of platform users with identity, email-verification state, current system
  role, last sign-in, and created/updated timestamps. It reuses the existing
  live `SUPER_ADMIN` admission and typed admin endpoint without introducing
  account detail views or system-role mutation.

- **Operations Console: user system-role management.** The Users panel can
  now promote a `USER` to `SUPER_ADMIN` or demote one back, from the existing
  inventory row. Consumes the already-shipped `PATCH /admin/users/:id`
  contract (ADR-037 fresh-auth, ADR-045 audit) with a new console-mutation BFF
  seam (fixed routes, Zod-validated bodies, topology-aware session/origin
  resolution) reusable by future console mutations. A destructive/sensitive
  change may prompt the operator to re-enter their password (step-up); the
  response is never streamed back to the browser, closing an adjacent
  pre-existing gap in the generic authenticated proxy for any upstream
  response carrying a bearer credential. Both directions revoke the target
  user's sessions; self-change and last-`SUPER_ADMIN` protections remain
  server-enforced, not duplicated client-side.

- **Scaffolding selector shadow evidence.** The existing required full
  scaffolding job now records a merge-base-trusted, fail-open would-run decision
  and uploads 30-day JSON evidence while still running all six generated rows
  unconditionally. The public optional-feature ownership contract now explains
  automatic closed-root discovery, required shared seams, and the honest
  reviewer boundary for novel unmarked semantics.

- **Scaffolding baseline measurement tool.** `pnpm measure:scaffold`
  (`scripts/measure/`) — an opt-in maintainer tool that instruments the
  scaffolding suite's real scenarios (install/build/test counts, observed-stage
  timing, disk usage, generated-tree fingerprints), inventories the operations
  emitted by their real plans, and statically classifies every transform module
  by its authoring shape. Not a CI gate; gathers the
  measured baseline needed for the scaffolding engine's own future
  simplification work.

- **Operations Console guide.** Adds one discoverable public guide for the
  shipped foundation's `SUPER_ADMIN` boundary, topology, isolated host session,
  downstream scaffold, deployment, verification, and safe extension contract.

- **Operations Console scaffold.** `pnpm init:project` now supports the
  one-time `--admin-console=disabled|path|host` choice and optional page slug,
  with an owned-path manifest that removes only console frontend/runtime
  wiring when disabled. The runtime hostname remains separate deployment
  configuration.

- **Operations Console host-mode sessions.** Adds a separate host-only
  `__Host-amcore_console_session` cookie, Redis vault namespace and `console`
  audience, live-super-admin credential admission, exact console-origin
  login/logout protection, and product/console session isolation. OAuth is
  intentionally not reused as a console-host shortcut.

- **Operations Console: Overview panel and locale switcher.** `GET
/admin/overview` reports this API instance's readiness (reusing the same
  checks as `/health/ready`), sanitized per-dependency up/down/unknown
  states, app version, and process role — always a typed `200`, even when
  the observed instance is degraded, so an "API instance not ready" result
  is never confused with a real failure to reach the endpoint itself (which
  still surfaces as the ordinary "temporarily unavailable" state). The
  console shell also gained a URL/cookie-only language switcher, entirely
  separate from the product session's locale preference and hidden on a
  single-locale fork.

- **Operations Console: Organizations panel.** The first functional console
  panel — a read-only, paginated list of every organization (name, slug,
  created/updated timestamps), reusing the console's live `SUPER_ADMIN`
  admission and a new console-scoped "Control Room" typography/visual
  treatment shared by the whole shell. `shared/api/server`'s `fetchBackend()`
  gained an optional `tokenResolver` so a caller with its own isolated
  session (the console) can supply its own token source without the shared
  transport needing to know a second session domain exists — every other
  call site is unaffected.

- **Operations Console Control Room shell.** Adds the isolated console
  Sidebar composition, localized overview placeholder, semantic console accent,
  and progress-aware console navigation without expanding console sessions,
  BFF/API contracts, or product-backoffice scope.

- **Operations Console routing foundation.** Adds the localized console
  placeholder, live SUPER_ADMIN page probe, host-aware console BFF namespace,
  startup hostname validation, and nginx/Caddy host-mode reference routing.

- **Operations Console access probe.** `GET /api/v1/admin/access` is a
  bearer-only, live `SUPER_ADMIN` policy check for the future Operations
  Console. It returns an empty `204` and never exposes profile, role, or
  permission data; missing credentials and API keys receive `401`, while
  non-super-admin bearer sessions receive `403`.

- **Top route progress bar.** A first-party (no dependency),
  YouTube-style navigation-progress indicator fixed to the top of the
  viewport, reduced-motion aware, and styled entirely from semantic design
  tokens (the first `shared/ui` component to use a CSS Module). `<Link>`
  clicks start it through a new `RouteProgressLink`
  (`shared/ui/route-progress-link.tsx`), using `next/link`'s `onNavigate` so
  an application's own cancelled navigation is correctly distinguished from
  Next's own internal `preventDefault()`; programmatic navigation starts it
  through `useRouteProgressRouter()`. Both are now the only sanctioned way
  to replace direct `Link`/`useRouter` navigation in `apps/web`, enforced by
  an ESLint guard. Toggleable via a documented,
  non-runtime `ROUTE_PROGRESS_ENABLED` source flag — see
  [Top route progress bar](docs/frontend/route-progress.md) for the full
  contract, and [Project scaffolding](docs/frontend/brand-theme-and-tokens.md#project-scaffolding)
  for the new `pnpm init:project --route-progress=disabled` flag, which only
  sets that flag's initial value (non-destructive, unlike the other two
  `init:project` dimensions).

### Changed

- Production web tabs check for a new build about every 30 seconds and on focus,
  then fully refresh to stop obsolete custom Server Action timers. Drafts may
  be lost and transient Action errors remain possible. Build identity survives
  image promotion/rollback; unavailable signals do not cause rapid retries.
- The service worker caches install icons only, preventing cached documents,
  RSC and build assets from reviving an old application offline.

- **Scaffolding verification pyramid.** The required full contract now uses
  six isolated, evidence-backed topology rows instead of eight overlapping
  install-bearing recipes, with one install and build command per row. The
  original eight recipes remain available as a weekly/manual exhaustive
  backstop; required check names and exhaustive fast planning/negative tests
  are unchanged.

- **Operations Console scaffold ownership.** Console removal and topology
  projection now derive from the public ownership manifest: files under its
  closed feature roots are discovered automatically, while contributions in
  shared code, configuration, tests, and docs require an explicit fail-closed
  seam. The `init:project` flags and generated project tree remain unchanged.

- **Transactional and manifest-backed downstream initialization.** The former brand initializer and
  `pnpm init:project` now materialize their complete plans before confirmation
  and apply a confirmed plan in one recoverable filesystem transaction. Shared
  scaffold files are composed semantically once, and external logo/icon inputs
  are validated and snapshotted before the prompt. Generated output, flags,
  guards, dry-run output, confirmation, diagnostics, and post-apply checks are
  unchanged. Storybook removal now derives closed roots, story files, and
  shared-file seams from the same ownership architecture, replacing its legacy
  providers without pair-specific adapters. The downstream projection also
  removes six previously retained Storybook-only references from mixed docs,
  CI comments, and `apps/web/.gitignore`, including a link to the deleted
  Storybook guide and obsolete verification recommendations.
  Single-locale projection now uses the same manifest-backed path and
  structural-operation pipeline: it statically imports only the selected
  message catalogue, removes the other catalogue from the generated graph,
  and synchronizes Russian email-template default expectations with the
  selected catalogue. It also rewrites the two typed frontend-URL test
  fixtures to the selected Russian locale after `SupportedLocale` narrows to
  `"ru"`, removes impossible English notification branches, and keeps the
  shared, Prisma, and fresh-fork SQL locale defaults aligned. Prefixless OAuth
  and web browser fixtures now match the generated topology, while RU browser
  expectations use concrete Russian accessible names. The selected catalogue
  is statically imported by the generated request config. The corrected
  projection also retains the shared Next proxy and its CSP nonce/header/
  reporting guarantees while removing only next-intl routing. Runtime email,
  notification, OAuth, and URL behavior and the public locale/URL contract are
  unchanged; the legacy projection generated failing tests, uncompilable RU
  fixtures, an incorrect RU database default, stale multi-locale browser and
  EN schema expectations, opposite-locale auth/OAuth fixtures, and removed the
  independent CSP security entrypoint. the former brand initializer now uses the same
  desired-state, ownership, structural-operation, and single-transaction
  pipeline. Its logo/icon inputs are snapshotted once as validated bytes plus
  mode before confirmation, and the former brand planners, step materializer,
  write closures, and compatibility executor have been removed. The public
  flags, prompts, output, repeatability, and generated bytes remain unchanged.

- **PostgreSQL 16 → 18.** The shipped/bundled reference database major moves
  from PostgreSQL 16 to 18 (`postgres:18-alpine`) across `docker-compose.yml`
  (`postgres`, `backup`, `restore`, `restore-drill`) and both API
  Testcontainers e2e pins. PostgreSQL 18's own Docker image changed its
  storage contract (`VOLUME /var/lib/postgresql`, not the pre-18
  `.../data`), so this is not an in-place data upgrade: a fresh
  `docker compose up` gets a new, empty PG18 volume
  (`postgres_data_pg18`), and an existing deployment's PG16 data must be
  migrated following the new
  [PostgreSQL major-version upgrade runbook](docs/operations/postgresql-major-upgrade.md)
  — the old `postgres_data` volume is never touched automatically. Prisma
  7.10.0 officially supports PostgreSQL 18. PostgreSQL 19 is not yet
  released as of this change and is intentionally not the target.

### Fixed

- **Single-locale console projection.** Generated single-locale forks now keep
  the rewritten `next/navigation` pathname imports in the external-import group,
  so the shipped console breadcrumb and navigation pass the normal lint gate.
  Scheduled exhaustive failures also retain their stage diagnostics as a
  short-lived workflow artifact instead of naming a runner-local file that is
  unavailable after the job ends.

- **Scaffolding-transform drift repair** (PR #401). Several
  `pnpm init:project` transforms (`--storybook=disabled` and others) had
  drifted from the real source files they rewrite, causing initialization to
  fail in a downstream fork; repaired and, for the first time, wired the full
  scaffold-transform contract suite into CI as two jobs declared required by
  the tracked strict ruleset (`scaffolding-contract`,
  `scaffolding-contract-full`) so this class of drift fails a PR once that
  ruleset is applied. Also fixed a `pnpm test:scripts`
  frozen-lockfile bug in CI specifically (a `ci-info`/`GITHUB_ACTIONS`
  interaction, only reproducible in real CI) and widened the private
  `ai/*`-path citation guard (`pnpm test:observability-contract`) to cover
  `scripts/*`, not just `apps/*`/`packages/*`/public
  `docs/`.

## [0.9.0] - 2026-09-09

### Added

- **Server-rendered graceful degradation** (ADR-079, P1 item 7).
  `shared/api/server/` — Server Components fetch `apps/api` directly (never
  looping back through this app's own `/api/*` routes), returning a closed
  `DataOutcome<T>` (`success`/`not-found`/`unavailable`) instead of
  throwing for a known `429`/`5xx`/timeout/network failure, reusing the
  BFF's session-vault token, trusted-client-IP relay, and header-allowlist
  discipline rather than duplicating it. `degradeSecondary()`/
  `resolvePrimary()` convert that outcome into what a page renders — both
  are ordinary render branches, never a throw: a secondary section degrades
  silently (logged once), primary content renders
  `shared/ui/primary-unavailable-fallback.tsx` (also logged once) instead
  of ever faking an empty state, with a locale-aware `router.refresh()`
  retry control. `shared/ui/section-error-boundary.tsx` (`catchError`) is
  the safety net for genuinely unexpected exceptions only — the only case
  `instrumentation.ts`'s `onRequestError` still needs to handle. A new
  minimal `shared/lib/server-logger/` (Pino, bounded/redacted fields,
  volume-suppressed) gives `apps/web` its own structured logging for the
  first time, closing a real gap between
  `docs/operations/observability.md`'s prior claim and reality. See
  [Server-rendered graceful degradation](docs/frontend/server-rendered-resilience.md)
  for the full pattern.

- **Observability documentation discoverability pass** (P1 item 6 closeout).
  Root `README.md` gains a dedicated "Observability / metrics & alerting"
  row (previously folded into a generic "Operations" line) and a
  Prometheus/Grafana/Alertmanager row in the Tech Stack table;
  `docs/README.md` gains routing entries for running and safely extending
  the monitoring stack, and the observability guide gains an end-to-end
  alert/dashboard/runbook/receiver extension recipe. No behavior change.
- **Observability contract verification** — the metrics/alerts/dashboard/
  runbooks shipped by the previous entries in this section are now a
  maintained, CI-checked contract rather than only documented. A new static
  CI tier (`pnpm test:observability-contract`, folded into the existing
  `promtool` job) extracts and cross-checks every alert/recording-rule and
  dashboard-panel PromQL expression, every runbook link/anchor/dashboard-panel
  citation, the Prometheus/Alertmanager image-pin consistency between
  `docker-compose.yml` and CI, and a public/private-boundary ratchet against
  a reviewed baseline of pre-existing private-path citations (new
  `scripts/observability-contract/`). A new live CI tier
  (`pnpm test:observability-contract:live`, new
  `Observability contract (live)` job) boots the real
  `local-infra`/`monitoring` Compose profiles to
  verify metric references and query evaluability against a live Prometheus,
  exact scrape-target/rule-group/Alertmanager-discovery state, Grafana's
  modern (`/apis/dashboard.grafana.app`) and classic dashboard APIs agree
  with the committed dashboard JSON, a real Grafana→Prometheus query round
  trip, and a from-scratch Grafana old-volume migration smoke. Both new CI
  contexts (`Observability contract (static)`,
  `Observability contract (live)`) are added to the tracked `strict`
  ruleset's required status
  checks — applying that on GitHub remains a separate owner action. See
  `docs/operations/observability.md` → "Observability Contract Verification".
- **Observability metric gaps closed ahead of the upcoming runbooks/dashboards
  track.** New `amcore_build_info`
  info-metric (`version`/`commit` from new `APP_VERSION`/`APP_COMMIT` env
  vars, `unknown` if unset); new `amcore_redis_ping_seconds` gauge (a cheap
  interim Redis-latency signal); new `amcore_notification_delivery_backlog`/
  `_due` and `amcore_ai_run_backlog`/`_due` gauges — the `notifications`/
  `ai-runs` BullMQ queues carry only one-attempt wake jobs, so their real
  backlog (in `notification_deliveries`/`ai_runs`) was previously invisible
  to `amcore_queue_jobs`.

- **Optional dev-only `monitoring` Docker Compose profile** — Prometheus +
  Grafana + Alertmanager, scraping this stack's own `api`/`worker` metrics
  over the authenticated `METRICS_AUTH_TOKEN` path via a Compose secret (never
  written to a tracked file). Loopback-only ports, no default Grafana admin
  password (the container refuses to start without one), never part of
  `docker-compose.prod.yml`. The verification harness alert rules (next) and
  dashboards land in and are proven against — see
  `docs/operations/observability.md` → "Local Verification Harness".
- **Shipped Prometheus alert rules** (`docs/operations/prometheus/amcore-alerts.yml`)
  covering HTTP errors, Node runtime, metrics-collector health, DB, Redis,
  queues, email, and realtime — every rule proven with a `promtool` test
  fixture and a new `promtool` CI job. Alertmanager
  (`docker/monitoring/alertmanager/alertmanager.yml`) routes by severity to
  a `page`/`ticket` receiver, with a CI-checked email/Telegram example to
  copy from and one worked `inhibit_rule`. An optional, off-by-default multiwindow
  multi-burn-rate SLO alerting layer
  (`docs/operations/prometheus/optional/amcore-slo-burn-rate.yml`) ships
  alongside it. See `docs/operations/observability.md` → "Alerting".
- **Shipped Grafana dashboard** (`docker/monitoring/grafana/dashboards/amcore-overview.json`)
  covering every metric-family category, auto-provisioned by the
  `monitoring` profile. Every panel's query was checked against this
  stack's own real scraped data before shipping. The Prometheus datasource
  now has a fixed `uid` so dashboard JSON can reference it reliably; a
  `grafana_data` volume created before this change migrates automatically
  on the next restart (verified against a real pre-existing volume, not
  only a clean one).
- **Runbooks** (`docs/operations/runbooks/`) — one file per alert category
  (`http`, `node-runtime`, `metrics-collector-health`, `db`, `redis`,
  `queues`, `email`, `realtime`), every anchor matching a shipped alert's
  `runbook_path` exactly: symptom, ranked likely causes, executable diagnostic
  PromQL and the matching dashboard panel, mitigation,
  and escalation guidance. `docs/operations/observability.md` also documents
  log shipping as an explicit non-goal: structured Pino JSON on stdout,
  rotated by Docker's `local` driver — no bundled shipper or searchable log
  store, and no way to correlate a `correlationId` across `api`/`worker`
  once either has rotated past it.
- **`pg_stat_statements` operations guides** — bootstrap, security settings,
  the dedicated `amcore_observer` role, credential-exposure recovery, and
  slow-query triage now have focused guides under `docs/operations/`. The
  bootstrap provides executable `postgresql.conf`, server-flag, and live-SQL
  paths, preserves existing preload modules, and treats extension installation
  and `pg_monitor` delegation as provider capabilities rather than assuming a
  managed service exposes a PostgreSQL superuser.
- **Hardened database-role provisioning and recovery** —
  `docker/postgres/setup-roles.sql` creates `amcore_migrator`,
  `amcore_runtime`, and `amcore_observer` as `NOLOGIN`; operators set strong,
  unique random passwords through psql's `\password` before enabling `LOGIN`.
  The bundled development PostgreSQL disables utility-statement tracking so
  inline role-management SQL cannot place cleartext passwords in
  `pg_stat_statements`. Recovery identifies affected credentials from change
  records, never mistakes the statement executor for the target role, never
  returns captured query text, and resets only exact `(userid, dbid, queryid)`
  entries. ADR-076 amended.

### Changed

- **`amcore_http_requests_in_flight` dropped its `route` label** — the label
  could only ever hold the literal placeholder `"pending"` (routing hasn't
  resolved at middleware entry), which is worse than no label at all. Now
  `{method,role}` only.
- **Raw email addresses removed from application logs.** Queued/processed/
  sent/dead-lettered email job logs now redact the recipient address
  (`a***@example.com`, domain kept) instead of logging it raw, and carry a
  stable `userId` alongside it (new optional field on the internal
  `SendEmailJobData` job schema) so a missed email stays traceable to an
  account after the job's own retention window. The registration/login
  success logs, which already carried `userId`, drop the raw `email` field
  entirely. See `docs/operations/observability.md`.

### Fixed

- **Deterministic formatting check after running Next.js or Playwright.**
  Prettier now ignores Next.js-managed `apps/web/next-env.d.ts` and
  Playwright's ephemeral `apps/web/test-results/`; generating either artifact
  no longer makes `pnpm format:check` fail on files that must not be maintained
  by hand.

## [0.8.0] - 2026-09-06

### Added

- **Production deploy profile: the build-once/promote-by-digest contract and
  a GitHub Environments setup checklist** (ADR-075). New
  [`docs/operations/production-deploy-profile.md`](docs/operations/production-deploy-profile.md)
  makes concrete a model that was previously described only in prose in
  [`docs/operations/deployment.md`](docs/operations/deployment.md): merge to `main` deploys
  `staging`; a `vX.Y.Z` tag deploys `production` only after re-pulling the
  exact digest `staging` already validated, gated by a required-reviewer
  GitHub Environment approval — never a rebuild from the tag. Includes a
  secrets/variables checklist (registry credentials, deploy keys, the
  migrator-role database URL, application secrets) mapped to
  environment-scoped vs. repo-scoped placement, an OIDC-preference note, and
  a self-hosted-runner isolation warning. This is a reference contract and
  setup checklist, not a live pipeline for AMCore upstream itself — see the
  doc's own "What this isn't" section.
- **Deploy workflow template implementing the production deploy profile
  contract.** New
  [`.github/workflows/deploy-template.yml`](.github/workflows/deploy-template.yml)
  with two structurally different paths, not just differently gated ones: a
  **build path** (`main`) that builds the `api`, `api` migrator, and `web`
  images once and pushes them to GHCR using only the workflow's own
  `GITHUB_TOKEN` (no secret to configure), and a **promote path** (a `v*` tag)
  that builds nothing — it resolves the digest the build path already
  published for that commit and fails loudly if that commit was never
  published, rather than silently building a fresh one. Each path deploys
  behind the matching GitHub Environment the profile doc describes.
  `workflow_dispatch`-only by design — it never runs on `push`/`pull_request`,
  so it adds no new required check and needs no configured secret to keep
  this repository's CI green. The final deploy step on each path is an
  illustrative placeholder until a fork points it at a real target.
- **VPS/Compose production hardening: an image-pull overlay, restart
  policies, bounded logs, and honest rollout guidance.** New
  `docker-compose.prod.yml`, applied on top of the reference stack
  (`docker compose -f docker-compose.yml -f docker-compose.prod.yml ...`):
  pins `migrate`/`api`/`worker`/`web` to immutable registry digests instead
  of building locally (`pull_policy: always`, fails loudly on a missing
  digest rather than silently building a fresh one), adds an explicit
  `restart: unless-stopped` to every long-running service, and bounds/rotates
  container logs (`local` driver, 20 MB × 5 files per container by default —
  Docker's unconfigured `json-file` default has **no** size cap at all). Base
  `docker-compose.yml` is unchanged; this overlay is additive and optional.
  [`docs/operations/deployment.md`](docs/operations/deployment.md) gained a
  new "Production rollout via registry (image-pull path)" section plus an
  explicit "Zero/low-downtime rollout" section stating plainly that a plain
  `docker compose up -d` is **not** zero-downtime, documenting the
  health-gated rolling-restart pattern as the routine path and blue-green as
  the escalation path for migration-carrying releases. The community
  [`docker-rollout`](https://github.com/wowu/docker-rollout) tool is named as
  an option for automating the rolling-restart pattern, with the caveat that
  it requires dropping `api`/`web`'s published host ports first (it scales to
  two replicas, which can't share a fixed port mapping) and reaching them
  through a reverse proxy on the Compose network instead.
- **A `restore-drill` compose profile that rehearses an actual restore, not
  just takes a backup.** New
  `docker compose --profile restore-drill run --rm restore-drill`: finds the
  most recent `amcore-*.dump`, restores it into a throwaway Postgres instance
  that lives only inside that one container, and runs an integrity smoke
  check. Never reads `DATABASE_URL` and has no dependency on the real
  `postgres` service, so it's safe to run against a live production host at
  any time. Motivated by GitLab's public 2017 database incident postmortem,
  where none of four backup/replication mechanisms turned out to be usable
  when needed — a `pg_dump` version mismatch had been silently failing every
  backup, and it was found only during the actual incident.
  [`docs/operations/backup-restore.md`](docs/operations/backup-restore.md)
  documents a suggested monthly cron/systemd-timer cadence.
- **Production database role separation: a migrator/owner role distinct
  from the app's runtime role** (ADR-076). New
  [`docker/postgres/setup-roles.sql`](docker/postgres/setup-roles.sql) and
  [`docs/operations/database-role-separation.md`](docs/operations/database-role-separation.md):
  `amcore_migrator` owns the schema and is used only by
  `prisma migrate deploy` (wired via `MIGRATION_DATABASE_URL`);
  `amcore_runtime` gets DML only — no `CREATE`, no ownership — and is what
  the running `api`/`worker` processes actually connect as (wired via
  `DATABASE_URL`). `ALTER DEFAULT PRIVILEGES` makes every table/sequence a
  future migration creates auto-grant to the runtime role, so ordinary
  schema changes never need a manual `GRANT`. This is AMCore's own
  prescription of standard Postgres least-privilege practice, not a
  Prisma-endorsed pattern — Prisma's own docs and a maintainer's own
  community answer on this exact question stop at "grant all privileges."
  AMCore's Prisma schema actually uses `multiSchema` (`core`,
  `notifications`, `ai` — never `public`, which no AMCore model uses), so
  the script and guide are schema-list-aware rather than assuming a
  single-schema layout, and sequenced in three steps since those schemas
  don't exist until Prisma's own migrations create them: role creation →
  `prisma migrate deploy` → runtime grants + `ALTER DEFAULT PRIVILEGES` per
  schema. Verified against a **real `prisma migrate deploy` run of every
  migration in this repo**, not a hand-written simulation: the migrator role
  still needs `CREATE` on the `public` schema specifically, even though no
  AMCore model lives there, because Prisma's own `_prisma_migrations`
  bookkeeping table is created in whatever schema the migration connection
  defaults to (`public`, per this repo's own `.env.example`) — without it,
  the very first migration fails before applying anything. `ALTER DEFAULT
PRIVILEGES FOR ROLE` also fails for a non-member admin connection
  (including one with `CREATEROLE`/`CREATEDB`, the shape several managed
  providers' admin user actually has); the script grants itself temporary
  membership and `SET ROLE`s unconditionally for the duration of the grants,
  then resets and revokes — one session, either a true superuser or a
  `CREATEROLE`-holding admin, no reconnection needed.
- **Secret rotation runbook.** New
  [`docs/operations/secret-rotation.md`](docs/operations/secret-rotation.md)
  covers what actually happens, verified against this repo's own code and a
  real Postgres, when you rotate `JWT_SECRET`, database credentials,
  `REDIS_URL`, OAuth secrets, or third-party API keys. The headline finding:
  rotating `JWT_SECRET` does not force a full re-login (refresh tokens are
  opaque, DB-verified strings independent of the JWT secret — `token.service.ts`),
  but it isn't a silent no-op either — tracing the real request path
  (`ensure-fresh-session.ts`'s time-based freshness check, `authenticated-proxy.ts`'s
  unretried single forward, `query-client.ts`'s no-retry-on-4xx policy) shows
  it produces real, visible 401s for up to `JWT_ACCESS_EXPIRATION` (15 minutes
  by default) per already-active session — but only if the secret is cut over
  atomically (blue-green, or a simultaneous full restart); a rolling restart
  specifically breaks this guarantee, since replicas verifying against the
  old and new secret simultaneously reject each other's tokens for as long as
  the rollout takes. The guide documents both the exposure-window options and
  the atomic-cutover requirement. Database credential rotation is verified
  safe under a rolling restart against a real Postgres 16 container
  (`ALTER ROLE ... PASSWORD` never affects already-open connections) — the
  opposite of JWT_SECRET's requirement, and the guide says so explicitly.
  Redis's plain `requirepass` behaves the same way as Postgres (verified
  against a real Redis 7 container: an already-authenticated connection
  survives a password change), with the real risk being a client's own
  automatic reconnect using a stale credential, not the rotation itself; ACL's
  documented multi-password support removes that risk entirely. Google
  OAuth's and AWS IAM's documented multi-credential rotation features are
  used where the provider actually supports them, cited to source, rather
  than assumed, and webhook signing secrets / the metrics scrape token are
  covered separately as two-sided secrets shared with an external party. This
  repo has no `kid`/key-ring support for JWTs — documented honestly as a
  single-secret rotation, with the gap tracked as a separate, explicitly
  deferred backlog item rather than glossed over.
- **Deployment platforms decision matrix.** New
  [`docs/operations/deployment-platforms.md`](docs/operations/deployment-platforms.md):
  VPS/Compose stays the only platform with a full owned recipe; Kubernetes,
  Cloud Run, Fly, Render, and Railway get durable, officially-sourced, dated
  mappings of how AMCore's `api`/`worker`/Redis/Postgres/SSE pieces land on
  each platform's own primitives, not maintained deploy scripts. No
  maintained Helm chart ships from this repo — deliberately, to avoid a
  second deployment artifact drifting from `docker-compose.yml` — with
  pointers to Katenary and the official `kubernetes/kompose` project for
  generating a starting chart. Vercel gets the most prominent caveat: `api`
  and `worker` cannot run there at all (Vercel Functions are
  invocation-scoped with a duration ceiling, never an unbounded persistent
  process), and Vercel has no first-party Redis since Vercel KV's December
  2024 discontinuation. Fly's documented autostop/autostart gotcha turns out
  to favor AMCore's shape rather than working against it: the gotcha is
  specifically about background work spawned from inside an HTTP handler,
  and Fly's own recommended fix — a separate process group with no service
  block — is exactly what AMCore's already-separate `worker` role already
  is. Closes out the production deploy reference profile track (P1 item 5,
  7 of 7 PRs).
- **"Going to production" onboarding path.** Root `README.md` and
  `docs/operations/README.md` now walk the six operations runbooks this
  track shipped (production deploy profile, VPS/Compose rollout, database
  role separation, backup & restore, secret rotation, deployment platforms)
  in the order a first-time production setup actually needs them, instead of
  leaving a reader to find each one separately from a flat doc index.

### Fixed

- **The documented upgrade procedure didn't recreate the `worker`
  container**, leaving it running the pre-upgrade image (and thus
  out-of-sync business logic) against an already-migrated schema after every
  release. `docs/operations/deployment.md`'s "Upgrades" section now
  recreates `api`, `worker`, and `web` together.
- **`docs/operations/production-deploy-profile.md`'s "What this page
  doesn't cover yet" list still named the `restore-drill` profile after it
  shipped**, a stale claim left behind by the PR that added it. Removed now
  that both `restore-drill` and DB role separation are real.
- **`docs/operations/deployment.md` had no links to any of its five sibling
  operations docs**, and `production-deploy-profile.md`'s own "doesn't cover
  yet" list still named the secret-rotation runbook and platform decision
  matrix as unwritten after both shipped — the same stale-forward-reference
  class already fixed once for `restore-drill`. Both corrected, plus a
  missing back-link from `database-role-separation.md` to `secret-rotation.md`.
- **Private `ai/` repository paths leaked into five shipped, forkable
  files** (`docker-compose.yml`, `.env.example`, `.github/dependabot.yml`,
  `.github/workflows/ci.yml`) as comment citations a fork cannot open.
  Removed; `docs/README.md` now names the same class of gap for `ADR-NNN`
  source citations explicitly, since the ADR record itself remains private
  pending an owner decision on publishing it.
- **ADR-029 was stale**: it documented a hardcoded
  `application_name: 'amcore-api'`, but `PrismaService` has set the
  role-specific `amcore-${PROCESS_ROLE}` since ADR-041. Updated to match.

## [0.7.0] - 2026-09-05

### Security

- **`apps/web` now ships a real browser security-header baseline and an
  enforced, nonce-based Content Security Policy by default** (ADR-074).
  Previously, `apps/web` emitted no security headers beyond a `/sw.js`
  block, and `apps/api`'s `helmet()` — which never touches `apps/web`'s
  HTML — was documented as covering this, which it did not.
  - Static headers on every response (`Referrer-Policy`,
    `X-Content-Type-Options`, a deny-by-default `Permissions-Policy`,
    `X-Frame-Options`, HSTS without `preload`).
  - A per-request nonce CSP for HTML/navigation requests: `script-src`
    with no `'unsafe-inline'` (a per-request nonce + `'strict-dynamic'`,
    the only mechanism that actually restricts script execution for
    Next.js App Router), Base UI's `CSPProvider` wired globally, and a
    structural guardrail against future CSP-sensitive Base UI components.
  - **Enforced by default in production**, `Report-Only` by default under
    `next dev` (`WEB_CSP_MODE` env var overrides either direction).
  - A minimal, same-origin CSP violation-reporting endpoint
    (`/api/csp-report`), rate-limited and body-capped, logging a redacted
    summary — observability only, not a protection mechanism.
  - See [`docs/frontend/browser-security-and-csp.md`](docs/frontend/browser-security-and-csp.md)
    for the full policy, how to add a third-party origin, and downstream
    route-scoping guidance for public/marketing routes.

## [0.6.0] - 2026-09-04

### Security

- **`apps/web`'s generic authenticated BFF proxy no longer relays inbound
  forwarded/client-IP headers to `apps/api`** (ADR-072). Previously, a
  browser's own `X-Forwarded-For`, `X-Real-IP`, `Forwarded`, and similar
  headers passed through `forwardRequestHeaders()` unmodified — harmless
  today (nothing on the `apps/api` side yet trusts them for the
  `apps/web → apps/api` hop), but a real spoofing vector for any future or
  downstream configuration that trusts that hop. First slice of Track 2
  (BFF client identity, throttling, and forwarded-header spoofing); the
  trusted client-IP relay and API-side verified-peer guard land separately.
- **`docker-compose.yml`'s `api` service now publishes its port to
  `127.0.0.1` by default, not `0.0.0.0`** (ADR-072, final slice of Track 2).
  Previously `api:5002` was reachable from any interface, including the
  public internet on a directly-exposed host — combined with a numeric
  `TRUST_PROXY` hop count (e.g. the documented Caddy quick start,
  `TRUST_PROXY=1`), this created a "multiple, different-length paths to the
  app" condition Express's own docs warn is spoofable. Nothing documented
  needs the broader binding: the bundled Caddy profile and the reference
  nginx config both reach `api` by its Docker network name, never through
  this published port. **If your deployment relies on `api:5002` being
  reachable from another host** (an external reverse proxy not on this
  compose network), set `API_PUBLISH_HOST=0.0.0.0` in `.env` and firewall
  the port yourself — see `docs/operations/deployment.md` → "BFF client-IP
  relay".

### Added

- **`WEB_TRUSTED_CLIENT_IP_HEADER`** (`apps/web`, ADR-072, disabled by
  default). When set to one of `x-real-ip`/`x-forwarded-for`/
  `cf-connecting-ip`/`true-client-ip`/`fastly-client-ip`, `apps/web`'s BFF
  proxy relays that inbound header's value to `apps/api` as a new,
  purpose-specific `X-AMCore-Client-Ip` header — only ever set from this
  resolved value, never a browser-supplied one.
- **`TRUSTED_WEB_PEERS`** (`apps/api`, ADR-072, disabled by default) —
  trusted by the global rate limiter's tracker resolver only when the
  inbound request's actual socket peer (never a forwarded header) is in
  this configured trusted set (real IPv4/IPv6 CIDR matching via Node's
  built-in `net.BlockList`); otherwise falls back to stock `req.ip`,
  identical to pre-ADR-072 behavior. Both this and
  `WEB_TRUSTED_CLIENT_IP_HEADER` above must be set together to get an
  effect — see `docs/frontend/api-consumption.md` → "Client-IP relay to
  `apps/api`" and `docs/operations/deployment.md` → "BFF client-IP relay".
  `getClientIp()`/audit-log IP and the invite-abuse limiter are unaffected.
- **`amcore_queue_paused{queue,role}` metric** — `1` if a queue is currently
  paused, `0` otherwise (`Queue.isPaused()`), replacing the pause signal
  lost from `amcore_queue_jobs` below.
- **`@RateLimit(policy)`/`@SkipRateLimit()`** (`apps/api`,
  `infrastructure/throttling/`) — the only supported way to override or
  exempt a route from the global rate-limit backstop, replacing seven
  duplicated raw literal overrides with two named policies
  (`RATE_LIMIT_POLICIES.PRIVILEGED_MUTATION`, `.EXPENSIVE_ACTION`). A
  metadata regression test (`rate-limit-decorator-coverage.spec.ts`) scans
  every controller and pins that `HealthController`/`MetricsController`
  stay fully exempt.
- **GCRA (Generic Cell Rate Algorithm) rate limiter** (ADR-073) —
  `infrastructure/throttling/` now owns the entire rate-limit mechanism.
  Every policy has a sustained `rate` and an instantaneous `burst`
  (defaults to `rate`) — the capacity concept a fixed-window counter
  cannot express at all, and the actual fix for the originally-reported
  production symptom this starter is meant to prevent by default (a real
  visitor's own page firing several parallel calls, or a few page visits
  in quick succession, tripping the global backstop even with fully
  correct per-visitor identity). Measured, not asserted: the identical
  reported traffic pattern against the old fixed-window defaults produced
  28 of 60 requests refused; against this one, 0 of 60 — permanent
  regression coverage in
  `apps/api/test/rate-limit-symptom-reproduction.e2e-spec.ts`.
- **`amcore_rate_limit_decisions_total{policy,outcome,role}` metric** —
  every global rate-limit admission decision, bounded `policy`
  classification (`default`/`privileged_mutation`/`expensive_action`/
  `custom`) and `outcome` (`allowed`/`refused`) — the calibration signal
  for revisiting `DEFAULT.burst` against real production traffic.

### Changed

- **`apps/web`'s default query retry policy no longer blindly retries every
  error** (ADR-073). TanStack Query's own default retries any error,
  including a genuine client-input 4xx, up to 3 times; `getQueryClient()`
  now never retries a 4xx except `429`, and honours a real `Retry-After`
  header (`ApiRequestError.retryAfterSeconds`) for the retry delay when the
  backend sent one — `apps/api`'s global rate limiter always does. Falls
  back to exponential backoff otherwise. Only `useQuery`/`useInfiniteQuery`
  are affected; `useMutation` never retried by default.
- **Rate-limit headers are now standard and unsuffixed** (ADR-073):
  `X-RateLimit-Limit`/`-Remaining`/`-Reset` and a real `Retry-After`
  (RFC 9110), replacing `@nestjs/throttler`'s non-standard
  `-short`/`-long`-suffixed forms — an unsuffixed `Retry-After` did not
  exist at all before this change. `X-RateLimit-Limit` reports a policy's
  `burst`, not its sustained `rate` (`remaining` counts down from
  `burst - 1` on the very first request from idle, so pairing it with
  `Limit = rate` would be self-contradictory). A global rate-limit refusal
  now also carries a real `errorCode: "RATE_LIMIT_EXCEEDED"` in the
  response body — previously it carried none.
- **`bullmq` bumped to 6** (`apps/api`). Added `ioredis` as an explicit
  dependency (BullMQ 6 no longer bundles it directly). Replaced the removed
  `Queue#client` with the v6 `queue.getBackend().client` escape hatch in
  `QueueService`'s producer-side Redis observability — behavior unchanged.

### Fixed

- **Bare `@SkipThrottle()` was a silent no-op** on `HealthController` and
  `MetricsController` — `@nestjs/throttler`'s bare `@SkipThrottle()` only
  skips a throttler named `'default'`, which AMCore never registered
  (`short`/`long`). Both now use `@SkipRateLimit()`, which is not scoped to
  any named-throttler concept at all; the metadata regression test above
  prevents this class of bug from recurring.

### Removed

- **`@nestjs/throttler` dependency** (ADR-073) — replaced by AMCore's own
  GCRA-based rate-limit mechanism (see Added above): `GcraRedisLimiter`/
  `GcraMemoryLimiter` and `RateLimitGuard`. The ADR-072 client-IP-relay
  trust behavior (`TRUSTED_WEB_PEERS` above) is unchanged, only the
  implementing class moved. See ADR-073 for the full "what this gives up
  vs. gains" rationale.
- **`amcore_queue_jobs{state="paused"}` label value.** BullMQ 6 no longer
  reports a per-job `paused` state — a paused queue's jobs are now counted
  as `waiting`. Any downstream Grafana panel or alert keyed on
  `state="paused"` needs updating to the new gauge above.

## [0.5.0] - 2026-08-29

### Added

- **`PROJECT_CONTEXT.md`:** new downstream-product contract fields —
  `i18n_mode`, `base_locale`, `supported_locales`, `frontend_storybook`,
  `theme_persistence`, `initialized_from_amcore_version` — laying the
  groundwork for the upcoming brand initializer and project initializer fork
  initialization tooling (ADR-071). AMCore upstream's own current choices are
  now recorded explicitly (`i18n_mode: multi`, `frontend_storybook: enabled`,
  `theme_persistence: local-storage`) rather than left implicit in the code.
- **Brand initializer** (ADR-071): a repeatable, non-destructive brand/
  identity initializer for downstream forks. Records product identity,
  upstream sync policy, workflow mode, and theme choices into
  `PROJECT_CONTEXT.md`; updates `apps/web`'s PWA manifest and the en/ru
  message catalogues; optionally copies user-supplied logo/icon files,
  validating icon pixel dimensions before copying. `--dry-run` computes and
  prints the full plan plus unified diffs without writing anything; apply
  mode refuses on a dirty git tree or an `ai/` maintainer checkout and runs
  `pnpm typecheck`/`pnpm lint` after writing to catch a broken result before
  it's committed. New root `devDependency`: `@clack/prompts` (interactive
  prompts only; flags use `node:util.parseArgs`). Root `scripts/**/*.mjs`
  also gained lint coverage (`pnpm lint` now runs `eslint scripts`),
  closing a pre-existing gap that let `scripts/dependency-freshness.mjs`
  slip through unlinted.
- **`pnpm init:project --mode=single --locale=<code>`** (ADR-071): a
  one-time, destructive transform that removes locale routing entirely for
  a downstream fork that only ever needs one language — see
  `docs/frontend/i18n-and-errors.md` → "Downstream: running a single-locale
  app". Moves `app/[locale]/*` up, deletes `proxy.ts`/`routing.ts`/
  `navigation.ts`/`params.ts` and the `LocaleSwitcher` feature, rewrites
  every affected import/call site, trims `SUPPORTED_LOCALES`/
  `DEFAULT_LOCALE` (and the `emailMessages`/`telegramGenericMessages`
  catalogues) to the chosen locale, and updates `PROJECT_CONTEXT.md`'s
  `i18n_mode`/`base_locale`/`supported_locales`. Unlike the former brand initializer, not
  repeatable — a second run refuses with a clear message rather than
  re-reading files the first run already moved. `--dry-run` computes and
  prints the full plan plus unified diffs without writing anything; apply
  mode runs the same safety guards as the former brand initializer plus a real
  `pnpm --filter web build` and the `api`/`web` unit-test suites after
  writing.
- **`pnpm init:project --storybook=disabled`** (ADR-071): a one-time,
  destructive removal of the Storybook surface entirely, for a downstream
  fork that doesn't want the component workshop — see
  `PROJECT_CONTEXT.md`'s `frontend_storybook` field. Deletes `.storybook/`
  and every co-located `*.stories.tsx` file, the CI `storybook` job and its
  Dependency Review advisory allowlist, the `storybook`/`build-storybook`/
  `test:storybook` scripts and every Storybook-only devDependency, the
  `eslint-plugin-storybook` config block, the Storybook Vitest project, and
  `docs/frontend/storybook.md` (updating every other doc that linked to
  it). Independent of the `--mode=single` locale dimension — either flag
  works alone or both together in one `init:project` invocation. Because
  this dimension edits `apps/web/package.json`'s dependencies (unlike the
  locale dimension), automated post-apply verification is skipped in favor
  of a printed manual follow-up: run `pnpm install`, then verify by hand.

### Changed

- **Docs closeout for brand initializer and project initializer (ADR-071):**
  the root `README.md` fork-onboarding callout, `docs/README.md`,
  `docs/frontend/README.md`, and `docs/frontend/brand-theme-and-tokens.md`'s
  downstream rebrand checklist now point at the actual commands instead of
  a stale "no rebrand CLI/init script in this starter" claim.
  `docs/frontend/storybook.md` gained the parallel "Downstream: disabling
  Storybook" section `docs/frontend/i18n-and-errors.md` already had for the
  single-locale transform.

## [0.4.0] - 2026-08-25

### Upgrading

This release lands the frontend/admin starter phase (Tracks 1-9). Several
changes are fork-breaking if you built on `v0.3.0`'s `apps/web`:

- **`src/views/` is renamed to `src/_pages/`.** A fork importing
  `@/views/...` directly needs to switch to `@/_pages/...`.
- **The grouped `features/auth/*` and `features/sessions/*` slices are
  flattened.** `features/auth/login` → `features/auth-login`, `.../logout`
  → `features/auth-logout`, `.../oauth` → `features/auth-oauth`,
  `.../register` → `features/auth-register`,
  `features/sessions/revoke-session` → `features/sessions-revoke`,
  `features/sessions/revoke-other-sessions` → `features/sessions-revoke-other`.
  The `features/auth` group barrel is removed — a fork importing
  `@/features/auth/...` or `@/features/auth` needs the specific flattened
  slice path.
- **The dashboard's Zustand UI-store sidebar state is removed.**
  `useUIStore`/`UIStoreProvider` no longer exist; shadcn's own
  `SidebarProvider`/`useSidebar()` now owns that state. A fork importing
  either from `@/shared/store` needs its own replacement.
- **`shared/ui`'s `Button` and `Label` are now built on Base UI, not
  Radix.** `Button`'s `asChild` prop is removed — Base UI has no
  equivalent under that name. A fork rendering
  `<Button asChild><a .../></Button>` needs to compose the link/anchor
  directly instead.

See the `### Changed` entries below for the full detail on each.

### Added

- **`apps/web`:** documented per-route client bundle baseline and
  methodology (`docs/frontend/bundle-budget.md`), re-derivable via
  `next experimental-analyze` and the build-native
  `route-bundle-stats.json`. CI-enforced bundle budget is deliberately
  deferred in this PR (data proven stable/non-vacuous via a real regression
  injection, but the analyzer's own size figures are interactive-UI-only
  with no JSON form) — see the doc's "CI enforcement: deferred" section for
  the self-contained reopening condition.
- **`apps/web`:** the full password-reset/email-verification email-link
  flow now has a frontend reference implementation — `/forgot-password`,
  `/reset-password`, `/verify-email`, `/resend-verification`. The backend
  has supported all four since the auth foundation was built; only the
  frontend consumer was missing. New BFF layer
  (`shared/api/bff/public-auth-action.ts`) for the two dedicated-route
  categories that need one (see `docs/frontend/api-consumption.md`);
  `LoginForm` gains its first real "Forgot your password?" link (the
  message key existed unused since i18n foundation work).
- **`apps/api`:** `PATCH /auth/me` now emits an `account.profile_updated`
  in-app notification when a real change was made (best-effort, never for a
  no-op request). The `account.profile_updated` definition previously
  existed with no producer wired to it.
- **`apps/web`:** browser API access now uses a BFF / Token Handler pattern
  backed by a Redis session vault. The browser holds only the opaque
  `amcore_session` cookie; backend access/refresh tokens stay server-side in
  Next Route Handlers. The reference UI now includes BFF-backed login,
  register, logout, Google OAuth entry point (shown only when configured),
  current-user reads/updates, locale persistence, and an active-sessions page.
- **`apps/web`:** added production-style frontend consumption hooks for avatar
  upload/delete, notifications feed/preferences/realtime, and AI
  conversations/runs/messages through the BFF. These are reference hooks, not
  product-specific notification or AI screens.
- **`apps/web`:** a four-layer frontend testing pyramid (ADR-069) —
  `msw/node`-backed integration tests for the real `/api/*` request
  contract; Playwright E2E split into a mocked lane (`page.route()` +
  Next's `experimental/testmode/playwright/msw` fixture, no real infra)
  and a real-stack lane (`docker-compose.yml`'s `local-infra` profile —
  the only layer that proves auth/BFF/cookies/Redis/App Router end to
  end); and `@axe-core/playwright` accessibility scanning (WCAG A/AA
  through 2.2) on the pages/states those E2E lanes already visit. New CI
  job `web-e2e`. Public guide: `docs/frontend/testing.md`.
- **`apps/web`:** Storybook component workshop (ADR-070) — `@storybook/nextjs-vite`
  with theme (`.dark` toggle matching the real app), i18n
  (`NextIntlClientProvider`), query, and MSW decorators (reusing the same
  `msw` handlers as the Vitest integration layer); `@storybook/addon-a11y`
  - `@storybook/addon-vitest` turn every story into a CI-gated
    accessibility check, a fifth layer of the testing pyramid above. Current
    coverage is all 19 `shared/ui` primitives and seven feature-flow references
    (login, register, forgot/reset password, verify/resend email, session
    revoke — the session story is the reference for this starter's real
    toast/mutation/query-invalidation pattern). New CI job `storybook`.
    Public guide: `docs/frontend/storybook.md`.

### Fixed

- **`apps/web`:** four accessibility/correctness defects found while
  building the new E2E and axe layers above, not shipped speculatively:
  the login/register pages had no `<h1>`; the "Sign up"/"Sign in" links
  inside body text relied on color alone at rest, below 3:1 contrast;
  `Alert`'s destructive variant text was below the 4.5:1 AA contrast
  minimum; and the icon-only `LogoutButton` (dashboard header) had no
  accessible name at all.
- **`packages/shared`:** `registerSchema`'s `name` field is optional (may
  be omitted) but `RegisterForm` defaulted it to `''`, which failed that
  same field's own `min(2)` the moment the form validated on submit —
  silently blocking every registration attempt that left the name field
  untouched. A blank string now normalizes to unset before the length
  check runs.
- **`apps/web`:** the destructive button variant's text color now uses a
  proper `--destructive-foreground` token instead of a raw `text-white`
  literal. This also fixes a pre-existing WCAG AA contrast failure in dark
  mode (white text on `--destructive` in dark mode was 3.6:1, below the
  required 4.5:1) — dark mode now uses a dark foreground (`#171717`) against
  the lighter dark-mode destructive red, which passes at 4.76:1. Light mode
  is unchanged (`#fafafa`, 4.63:1).

### Changed

- **`apps/web`:** the FSD Pages layer directory is renamed `src/views/` →
  `src/_pages/`, matching the target name `docs/frontend/architecture-and-conventions.md`
  already documented. A fork importing `@/views/...` directly needs to switch
  to `@/_pages/...`. Alongside the rename, `(dashboard)/page.tsx` now follows
  the route-thinness rule: the route file only reads the session and renders
  a `_pages/dashboard/DashboardPage` composition, rather than inlining JSX
  itself (Track 9, starter cleanup).
- **`apps/web`:** the grouped `features/auth/*` and `features/sessions/*`
  slices are flattened to ungrouped slices — `features/auth/login` →
  `features/auth-login`, `.../logout` → `features/auth-logout`, `.../oauth` →
  `features/auth-oauth`, `.../register` → `features/auth-register`,
  `features/sessions/revoke-session` → `features/sessions-revoke`,
  `features/sessions/revoke-other-sessions` → `features/sessions-revoke-other`
  — matching `features/locale-switcher`'s existing flat shape. The
  `features/auth` group barrel is removed; a fork importing
  `@/features/auth/...` or `@/features/auth` needs to switch to the specific
  flattened slice path (Track 9, starter cleanup).
- **`apps/web`:** `(dashboard)/layout.tsx` is now a real Sidebar app shell
  instead of a fixed header bar — `shadcn add sidebar` (Base UI) via the
  documented scratch-worktree procedure, hand-ported into `shared/ui/sidebar.tsx`
  (plus its `sheet.tsx`/`tooltip.tsx`/`separator.tsx` dependencies), with a
  new `widgets/app-shell` composition (nav, account footer, locale switcher,
  sign-out). The generated primitives shipped with hardcoded English text
  (`Sidebar`'s mobile sr-only heading, `SidebarTrigger`/`SidebarRail`'s
  toggle label, `Sheet`'s close button) — fixed the same way as the existing
  `DialogContent`/`Toaster` `closeLabel` pattern: `Sidebar` requires
  `mobileTitle`/`mobileDescription`, `SidebarTrigger`/`SidebarRail` require
  `toggleLabel`, `SheetContent` requires `closeLabel`. The Zustand
  `sidebarOpen`/`toggleSidebar` UI-store state it used to stand in for is
  removed — shadcn's `SidebarProvider`/`useSidebar()` now owns that state
  directly, and `UIStoreProvider` is removed from the app/Storybook since
  nothing else used the store. A fork importing `useUIStore`/`UIStoreProvider`
  from `@/shared/store` needs its own replacement. The collapsed/expanded
  choice persists across reloads: `(dashboard)/layout.tsx` reads the
  `sidebar_state` cookie server-side (`await cookies()`) and passes it back
  as `defaultOpen`, and the mobile Sheet closes itself on navigate — both
  covered by `e2e/real-stack/app-shell.spec.ts` (Track 9, starter cleanup).
- **`apps/web`:** `shared/ui`'s `Button` and `Label` primitives are now built
  on Base UI (`@base-ui/react`) instead of Radix, per the shared-UI/shadcn
  baseline track. **`Button`'s `asChild` prop is removed** — Base UI has no
  equivalent under that name. A fork rendering `<Button asChild><a .../></Button>`
  needs to switch to composing the link/anchor directly, matching whatever
  render-prop pattern the eventual `docs/frontend/shared-ui-and-shadcn.md`
  guide documents. No other `shared/ui` primitive is affected yet.

## [0.3.0] - 2026-08-09

### Upgrading

This release changes default behavior and import paths that a fork built on
`v0.2.0` may depend on:

- **Default locale changed from Russian to English.** `User.locale`'s column
  default, `User.timezone` (`Europe/Moscow` → `UTC`), and `@amcore/shared`'s
  `DEFAULT_LOCALE` all flipped for _new_ installs. Russian remains a fully
  supported locale — a user who registers with `Accept-Language: ru` or an
  explicit `locale: "ru"` still gets Russian throughout, including email. The
  migration changes column defaults only; existing rows are deliberately not
  backfilled, since a stored value cannot be told apart from a preference the
  user actually chose. If your fork wants existing users moved to the new
  defaults, that is a separate opt-in data migration you must write yourself.
- **Every `apps/web` route now lives under an explicit `/en/...` or `/ru/...`
  locale prefix.** A bare path (e.g. `/login`) redirects to the prefixed
  route rather than rendering directly. Any hardcoded links to unprefixed
  paths need updating.
- **Layer-level barrel imports no longer exist.** `@/features`, `@/shared`,
  and other layer-level import targets were removed. Import the concrete
  module (`@/shared/ui/button`) or the slice's public API
  (`@/features/auth-login`) instead.
- **The DOM `style` prop is now rejected by lint.** Colors must come from
  design tokens; a genuinely dynamic inline style needs an explicit
  `eslint-disable` with a reason.
- **Breaking for forks that added a `message:` string to a shared Zod
  schema.** A schema-level message outranks the frontend's per-parse error
  map and silently defeats localization for that field. Use
  `params: { errorCode }` in a `superRefine` instead.

### Added

- **The frontend architecture and styling contracts are now enforced, not just
  documented.** `docs/frontend/` had promised lint enforcement in four places;
  this delivers it. Layer direction and slice public APIs are checked by
  `eslint-plugin-boundaries`; Tailwind's default palette (including behind
  variants such as `dark:`/`hover:`), raw colours in arbitrary values, and the
  DOM `style` prop all fail lint; and CSS Modules — now a supported styling
  surface for local component CSS — are guarded by Stylelint so colour still
  comes from `var(--token)`. `app/globals.css` is deliberately exempt, since
  that is where the tokens are declared.
  Two consequences for anyone updating a fork: `@/shared/ui` and the other
  layer-level barrels no longer exist as import targets — import the module
  (`@/shared/ui/button`) or the slice (`@/features/auth-login`) — and inline
  `style` on DOM elements is rejected outright, so a genuinely dynamic value
  needs an `eslint-disable` with a reason. New guide:
  `docs/frontend/fsd-boundaries-and-guardrails.md`, which also documents when to
  use `'use client'`, `client-only` and `server-only`. **ADR-066.**

### Fixed

- **Colour contrast was computed from a wrong value for shorthand hex.**
  `hexToRgb` parsed `#fff` as `4095` and returned a plausible-looking but
  incorrect colour with no error, so the WCAG AA token checks would have graded
  the wrong pair had any token used the three-digit form. Shorthand hex is now
  expanded, with a regression test.

- **The ESLint rule banning a process-global Zod locale was silently disabled in
  all application code.** ESLint flat config _replaces_ a rule's options when a
  later block configures the same rule for the same files — it does not merge
  them. Two blocks each set `no-restricted-syntax` for `apps/web/src/**`, so the
  later one won and the `z.config(z.locales.*)` selector vanished from the
  effective config. It survived only in test files, the one place the later
  block was `ignores`d, which is why nothing caught it: the ban applied exactly
  where nobody writes that call and nowhere it mattered. All selectors now live
  in one options object, with a deliberately narrower block relaxing the
  non-ASCII copy rule for test fixtures. `apps/web/src/test/eslint-guards.test.ts`
  now proves each guard fails on the defect it exists for, and fails the build
  if two blocks ever configure `no-restricted-syntax` or `no-restricted-imports`
  over an identical file set again.

- **Links in emails and notifications had no locale prefix.** Since routes moved
  under `/en/...` and `/ru/...`, a server-generated link to a bare path was
  resolved by cookie or `Accept-Language` — which a link _from an email_ cannot
  rely on, because the recipient may open it in a browser that has never visited
  the app. A Russian verification email opened an English page. Verification,
  password-reset, invite-accept, notification CTAs, and the OAuth callback and
  account-linking redirects now build their URL with the new
  `localizedFrontendUrl()` from `@amcore/shared`, using the locale the backend
  already knows.

- **Email durations were hardcoded in Russian regardless of the recipient's
  locale.** `auth.service.ts` built the validity window as
  `` `${hours} часов` `` / `` `${minutes} минут` ``, so an English-locale user
  received an otherwise-English email reading "This link is valid for 24
  часов." The invite email had the same problem via an inline
  `locale === 'en' ? '7 days' : '7 дней'` ternary. Durations are now passed as
  numbers (`expiresInMinutes` / `expiresInHours` / `expiresInDays`) and
  pluralized by the message catalogue through ICU, which also fixes the
  declension — the old strings read "1 часов" and "2 дней" for any count. A test
  now enforces that every locale supplies the CLDR plural categories its
  language requires (`few`/`many` for Russian), which the existing email parity
  guard did not cover.
- Removed the leftover fitness/finance/subscriptions product copy from the
  welcome email in both locales.

### Added

- **Public i18n guide: `docs/frontend/i18n-and-errors.md`** — where copy lives,
  and step-by-step recipes for adding a UI string, adding a backend error code
  end to end, localizing form validation, adding a third locale, and running a
  fork single-locale. Includes the rules that are easy to get wrong and hard to
  notice: never inline user-facing text, never render the backend's `message`,
  never put a literal `message` in a shared schema, never set a global Zod
  locale, and never hand-roll pluralization. `AGENTS.md` carries the short
  version so an agent hits the rules before the guide.

- **Form validation messages are now localized per parse instead of via a
  global Zod locale.** `apps/web` called `z.config(z.locales.ru())` once at
  startup. That setting is process-global, cannot be scoped to a request or a
  render ([colinhacks/zod#4986](https://github.com/colinhacks/zod/issues/4986)),
  and therefore cannot represent two live locales — and being called from a
  `useEffect` it never applied during server rendering at all. Replaced with a
  per-parse error map: build forms with the new `useLocalizedForm(schema)`.
  Server-returned field errors are localized too — `useFormMutation` now
  translates `errors[]` by code via `useFieldErrorTranslator` rather than
  writing the backend's English `message` into the form.
  **Breaking for forks that added `message:` to a shared Zod schema:** a
  schema-level message outranks the per-parse map in Zod's precedence and
  silently defeats localization for that field. The four such messages in
  `packages/shared/src/schemas/api-keys.ts` were removed; those issues already
  carry `params.errorCode`, which the frontend translates. Raw API consumers
  now receive Zod's default `"Invalid input"` in `errors[].message` for those
  four scope-grammar failures — `errorCode` remains the stable field to branch
  on, as `docs/auth/reference.md` documents. An ESLint rule blocks
  reintroducing a global Zod locale.

- **API errors are now localized by `errorCode` instead of showing the
  backend's own message.** ADR-023 has the backend emit stable machine-readable
  codes plus an English, developer-facing `message`, and the frontend translate
  by code — but the frontend half was never built: `getErrorCode()` existed and
  was called nowhere, the forms rendered `response.data.message` verbatim, and
  no catalogue had an `errors` section. A Russian user saw English backend prose
  on every API failure. All 26 codes across the five shared enums are now
  translated in both catalogues, network failures and timeouts get their own
  client-side codes so every failure flows through one path, and
  `shared/api/errors.ts` returns codes only — no user-facing prose remains in
  that layer. Unrecognised codes fall back to a generic message plus the
  `correlationId`, never the backend text. Render failures with the new
  `<ApiErrorAlert>` or `useApiError()`.
  A coverage test derives its expectations from the shared enums, so adding a
  backend code without translating it now fails the build instead of silently
  degrading the UI — which is how the original gap went unnoticed.

### Changed

- **`apps/web` routes now live under a `[locale]` segment** and the web app
  serves both English and Russian. Previously `src/i18n/request.ts` hardcoded
  `const locale = 'ru'` and only `messages/ru.json` existed, so the "i18n-ready"
  setup could not actually render a second language. Every locale is explicit
  in the URL (`/en/login`, `/ru/login`); `/login` redirects to `/en/login` and
  an unsupported locale is a 404 rather than a silent fallback. The prefix is
  deliberately `'always'` rather than the tidier `'as-needed'`, because the
  latter needs a proxy rewrite that Next's standalone server (what the Docker
  image runs) does not apply, turning `/login` into an infinite self-redirect —
  see vercel/next.js#91844. Locale resolution follows URL prefix → the signed-in
  user's stored `User.locale` → the `NEXT_LOCALE` cookie → `Accept-Language` →
  the default, and a new language switcher persists the choice to
  `PATCH /auth/me` so it follows the user across devices and into their email.
  `messages/en.json` is now the source of truth and `ru.json` a full
  translation; a test enforces that the catalogues have identical keys, and
  translation keys are type-checked so a typo fails `pnpm typecheck`. Navigation
  must be imported from `@/i18n/navigation` — an ESLint rule blocks `next/link`
  and the locale-unaware `next/navigation` helpers, which drop the locale
  prefix silently. Also removed the leftover fitness/finance/subscriptions
  placeholder copy from the dashboard and the message catalogue. See
  `docs/frontend/architecture-and-conventions.md` → "Locale routing".
- **Breaking for new installs:** AMCore's base locale is now English. The
  `User.locale` column default changed from `ru` to `en`, `User.timezone` from
  `Europe/Moscow` to `UTC`, and `DEFAULT_LOCALE` in `@amcore/shared` from `ru`
  to `en`. Russian remains a fully supported locale — `SUPPORTED_LOCALES` is
  unchanged apart from ordering, and a user who registers with
  `Accept-Language: ru` or an explicit `locale: "ru"` still gets Russian, as do
  all their emails and notifications.
  **Upgrade note:** the migration changes column defaults only
  (`ALTER COLUMN ... SET DEFAULT`); **existing rows are deliberately not
  backfilled**, because a stored value cannot be distinguished from a
  preference the user actually chose. If your fork has users who never chose a
  locale explicitly and you want them moved to the new defaults, that is a
  separate opt-in data migration you must write yourself.
- Consolidated locale-default handling onto a single source. The default locale
  and the supported-locale list were previously re-declared in six places
  (`@amcore/shared`, a local constant in `notifications.service.ts`, a
  hardcoded `z.enum` in the email job schema, a `'ru'`-defaulting ternary in
  `invite.service.ts`, two verbatim copies of a `toLocale()` helper in the
  notification deliverers, and four inline `as 'ru' | 'en'` casts in
  `auth.service.ts`), so changing the default in one place silently left the
  others behind. All now derive from `SUPPORTED_LOCALES`/`DEFAULT_LOCALE`
  via a new exported `coerceSupportedLocale()` helper, which also replaces an
  unchecked `as SupportedLocale` cast in the notification feed.
- An organization invite sent to an email with no AMCore account is now
  rendered in the base locale rather than always in Russian.

### Added

- Implemented a working light/dark/system theme for `apps/web`, with a
  neutral default token palette and no-flash pre-hydration script — the
  previous theme toggle existed in the Zustand UI store but was never
  wired to the DOM, so the app always rendered a hardcoded dark-violet
  palette regardless of the stored preference. `system` is now the
  default, resolved via a small AMCore-owned module
  (`shared/lib/theme.ts` + `ThemeProvider`) rather than the `next-themes`
  dependency. Added `docs/frontend/brand-theme-and-tokens.md`: token
  architecture, the downstream rebrand checklist, and contrast
  expectations (enforced by a new dependency-free WCAG AA test that reads
  the actual `globals.css` values).
- Generated real PWA manifest icons (`icon-192x192.png`,
  `icon-512x512.png`, `icon-512x512-maskable.png`) from the existing AM
  brand mark — `manifest.ts` previously referenced icon files that didn't
  exist, so the install prompt/splash screen 404'd. The AM logo itself is
  unchanged; only the manifest's leftover personal-product description
  and hardcoded dark-violet colors were replaced with neutral
  starter-appropriate values.
- Documented the frontend architecture contract for `apps/web`: FSD layer
  boundaries on top of Next.js App Router, route-thinness rules, Server/Client
  Component defaults, the server-state-vs-client-state split, and how the
  frontend consumes the backend — `docs/frontend/` (new).
- Documented the avatar upload (`POST /auth/me/avatar`) and AI artifact upload
  (`POST /ai/conversations/{id}/artifacts`) endpoints as `multipart/form-data`
  in Swagger, with a binary `file` field — the Swagger UI "Try it out" panel
  previously had no way to attach a file for either endpoint.
- Documented the API-key management endpoints (`POST/GET/DELETE /api-keys`) in
  Swagger with a proper `api-keys` tag and per-operation summaries — they were
  previously present in `/docs` with no grouping or descriptions at all.
- Documented AMCore API keys as a second named OpenAPI bearer security scheme
  (`apiKeyBearer`, `Authorization: Bearer amcore_live_<id>_<secret>`) in the
  Swagger UI at `/docs`, applied to exactly the ADR-034 allowlisted routes.
  Previously the API-key credential was accepted by the runtime but entirely
  invisible in the published API surface. A new e2e guardrail
  (`apps/api/test/openapi.e2e-spec.ts`) shares the same allowlist as
  `auth-decorator-coverage.spec.ts` so the two can't drift.
- Documented `TELEGRAM_API_BASE_URL` as a supported relay override for
  deployment regions where `api.telegram.org` is network-blocked, in
  `docs/notifications/README.md`'s Telegram channel section and `.env.example`
  (previously only usable by reading the client source — it was labeled as a
  test-only knob).

### Fixed

- Unified the Bull Board dashboard's Swagger tag from `Admin` to `admin`,
  matching the casing already used by every other admin-surface controller —
  previously the Swagger UI sidebar showed two separate groups for what is
  conceptually one area.

## [0.2.0] - 2026-07-27

### Security

- Added an opt-in **`TRUST_PROXY`** setting and stopped trusting client-controlled
  forwarded headers when resolving the client IP. `getClientIp` (used by audit and
  request logs) now returns Express's `req.ip`, which honors `trust proxy` — default
  `false` uses the socket peer (not spoofable); set `TRUST_PROXY` to your proxy
  topology (`loopback`, a subnet/CIDR, or a hop count) behind a trusted reverse
  proxy/LB. Previously `X-Real-IP`/`X-Forwarded-For` were trusted unconditionally,
  letting a caller forge the logged/audited IP.
- Pinned the `apps/api` production/runner Docker base image (`node:24-slim`) to
  a specific digest instead of a mutable tag, and removed the base image's
  bundled `npm`/`npx` from the runner (unused at runtime; source of an
  unpatched base-image CVE).
- Pinned the `apps/web` production/runner Docker base image (`node:24-alpine`)
  to a specific digest instead of a mutable tag, matching `apps/api` (OSSF
  Scorecard's `Pinned-Dependencies` check had flagged it as unpinned).
  Extended `scripts/dependency-freshness.mjs`'s Docker digest-drift check to
  cover both Dockerfiles — it previously only tracked `apps/api`.
- Patched a transitive dev-only `js-yaml@3.14.2` DoS (CVE-2026-53550 /
  GHSA-h67p-54hq-rp68) pulled in via Jest's coverage tooling, now pinned to the
  patched `3.15.0`.
- `strict` repo setup (`scripts/setup-repo-security.sh`) now enables **Dependabot
  security updates** (`automated-security-fixes`) in addition to alerts. Because
  `dependabot.yml` ignores semver-majors, this is the only channel that
  auto-opens a fix PR for a vulnerability whose patched release is a major bump.
  Forks do not inherit repository settings, so this must be applied per repo.

### Changed

- Bumped the minimum/targeted Node.js runtime from 22 (Maintenance LTS) to 24
  (Active LTS) across `engines`, `.nvmrc`, CI, and both `apps/api`/`apps/web`
  Docker base images.
- Modernized Prisma packaging for the API: Prisma Client now uses the Prisma 7
  source-generated `prisma-client` generator, the app runtime image is slimmed by
  excluding Prisma CLI/studio tooling, and production migrations run from a
  dedicated CLI-capable migrator image/target before app rollout.
- Replaced the deprecated `@react-email/components` dependency with a small,
  vendored set of the 10 email JSX primitives AMCore's templates actually use
  (`apps/api/src/infrastructure/email/react-email/`), avoiding both the
  deprecated package and the unified `react-email` package's ~65 MB of
  CLI/dev-server/editor dependencies in the production image.
  `@react-email/render` remains an external dependency.
- Docker Compose health checks now probe the IPv4 loopback `127.0.0.1` instead of
  `localhost`. On minimal/Alpine base images `localhost` can resolve to IPv6 `::1`
  first while the app listens on IPv4, flapping the container to `unhealthy`; the
  explicit IPv4 target keeps the readiness probe deterministic across the images a
  fork may build on.

### Added

- Added TLS/reverse-proxy setup and database backup/restore to
  `docs/README.md`'s "Find the right guide" intent table and its Operations
  documentation-map entry — the top-level docs map didn't mention either
  guide even though `docs/operations/deployment.md` and
  `docs/operations/backup-restore.md` already covered them.
- Added **optional bundled `backup`/`restore` compose profiles**
  (`docker/postgres/backup.sh`, `docker/postgres/restore.sh`,
  `docker-compose.yml`) for the logical-dump fallback described in
  `docs/operations/backup-restore.md`. `COMPOSE_PROFILES=...,backup` runs a
  scheduled `pg_dump` (custom format, atomic rename on success) on
  `postgres:16-alpine` — no third-party backup image — targeting
  `COMPOSE_DATABASE_URL` if set, else the bundled `postgres` service;
  `BACKUP_INTERVAL_SECONDS` (default daily) and `BACKUP_RETENTION_DAYS`
  (default 7, pruned automatically) are configurable. Restore is a one-shot,
  like `migrate` — it never runs on a normal `docker compose up`; it needs
  its own `restore` profile _and_ an explicit `run`:
  `docker compose --profile restore run --rm restore <dump-filename>`
  (`pg_restore --clean --if-exists --no-owner`). This is a logical dump, not
  point-in-time recovery — the doc's honesty caveat and the managed/self-hosted
  PITR guidance are unchanged. `docs/operations/backup-restore.md` also now
  explains the backup interval is a sleep-based countdown (not a wall-clock
  cron schedule), where dumps are stored (the `postgres_backups` volume, and
  how to redirect it for offsite storage), and that logs are Docker logs for
  the backup service (stdout/stderr only, no separate log file). TLS/
  reverse-proxy and backup/restore are now listed in the root `README.md`
  capability table and `AGENTS.md`'s operations pointer, alongside the
  existing `docs/operations/` guides.
- Documented **backup & restore** (`docs/operations/backup-restore.md`):
  which strategy fits which deployment (managed-provider PITR as the
  recommended default; self-hosted WAL archiving via pgBackRest/WAL-G for
  real production; a logical-dump fallback for small/self-hosted
  deployments, with an explicit **dump ≠ PITR** caveat), how the compose
  `backup`/`restore` profiles are used, and what's out of scope (object
  storage, secret rotation, Redis). Cross-linked from `deployment.md` →
  "Rollback" and the operations doc map.
- Added an **optional bundled Caddy `edge` compose profile**
  (`docker/caddy/Caddyfile`, `docker-compose.yml`) for automatic HTTPS with
  minimal configuration. It **replaces** a reverse proxy — not an addition
  alongside nginx/Traefik/a cloud LB — enabled via
  `COMPOSE_PROFILES=...,edge` plus `CADDY_DOMAIN`/`CADDY_EMAIL`/`TRUST_PROXY=1`
  (the shared `x-app-env` anchor now forwards `TRUST_PROXY` to `api`/`worker`,
  default `false`). Fronts `api` by default (a commented block, with
  `CADDY_WEB_DOMAIN` passed through to the `caddy` service, adds `apps/web`
  on a second domain). Unlike the nginx example, Caddy needs no
  `client_max_body_size` or SSE-buffering config, and sanitizes
  `X-Forwarded-*` by default — hence the `TRUST_PROXY=1` recommendation
  (Caddy is exactly one hop). Documented in `docs/operations/deployment.md`
  under "TLS & reverse proxy" → "Optional bundled edge: Caddy", with the same
  compose-only-path honesty caveat as the nginx guidance.
- Documented **TLS & reverse proxy** setup in `docs/operations/deployment.md`:
  the two rules any edge proxy (nginx, cloud LB, Kubernetes Ingress) must
  follow — terminate TLS and forward plain HTTP, and sanitize `X-Forwarded-*`
  (overwrite at nginx, or the exact trusted hop/CIDR via `TRUST_PROXY` for LBs
  that append by default, e.g. AWS ALB) — paired with the existing opt-in
  `TRUST_PROXY` setting, a reference nginx config (current `http2 on;` syntax,
  `client_max_body_size` sized to the AI artifact upload ceiling, header
  overwrite, SSE-tuned location block), and a cloud LB/Ingress note. The prior
  `TRUST_PROXY` explanation under "Realtime SSE behind a proxy" now points
  here instead of duplicating it.
- Extended the backend extension docs: an "Adding an external service / infra
  dependency" guide (config, client/service seams, health, lifecycle, process role,
  tests) alongside the environment-variable guide, an `AGENTS.md` pointer to the env
  workflow + coverage guard, and actionable failure messages on the coverage guard.
- Added a CI guard (`apps/api/src/env/schema/env-example-coverage.spec.ts`) that
  fails if `.env.example` drifts from the env schema — every schema key must be
  documented (active or commented) and no example key may be unknown to the schema
  (compose-only and dynamic `WEBHOOK_*_SECRET` keys are allow-listed). Completed
  `.env.example` into a full reference (GitHub/Apple OAuth, Telegram callback, RBAC
  cache knob) and documented the flow in the backend "Adding an environment
  variable" guide.
- Added a weekly **Dependency freshness** workflow
  (`.github/workflows/dependency-freshness.yml` + `scripts/dependency-freshness.mjs`)
  that upserts a single tracking issue listing the update signals Dependabot does
  not raise: ignored semver-major npm updates, Docker base-image digest drift, and
  newer curl-pinned CLI tool releases. Report-only — it opens no PRs.
- Added the email extension contract for downstream product emails, including
  `NotificationsService` vs `EmailService` selection, template wiring, queueing
  rules, required tests, and secret-bearing email invariants.
- Documented repository workflow modes (`strict`, `flexible`, `custom`) so
  downstream products can choose their GitHub enforcement model instead of
  inheriting AMCore upstream's strict protected-`main` workflow by default.
- AI capability layer — multimodal foundation (Track C, Arc G). Storage-backed **image (JPEG/PNG/WebP)
  and PDF** artifacts with capability-gated routing. **Upload** (`POST /ai/conversations/:id/artifacts`,
  bearer, owner-only, throttled): magic-byte validated (never the client `Content-Type`; no GIF/SVG),
  stored **private** (never a public/signed URL), recorded as an `UNTRUSTED` `AiArtifact`. **Run input**
  references artifacts by id (`artifact_ref` content parts); at run creation the producer validates each —
  conversation scope (no-leak `400`), the frozen model's capability (`vision`/`pdf`), the bound assistant's
  `allowedModalities`, a per-message count + raw-byte budget, and a **rebind matrix** (an artifact may be
  reused only after its bound run is `FAILED`/`CANCELLED`/`EXPIRED`; `409` on
  `QUEUED`/`RUNNING`/`WAITING_APPROVAL`/`WAITING_HUMAN`/`COMPLETED`) — all in the run-creation transaction.
  The **worker** fetches bytes server-side and inlines them into a multimodal provider request as sibling
  parts inside the **same Arc D untrusted user-turn container** (never `system`); the system instruction
  gains a multimodal untrusted-data policy (defense in depth). **Download**
  (`GET /ai/conversations/:id/artifacts/:artifactId`, app-mediated, attachment + `nosniff`, no Range) is
  owner-or-cross-user-operator, matching the Arc F transcript posture (step-up + bounded reason for a
  cross-user operator), with a content-free **fail-closed** `ai.conversation.artifact_accessed` audit
  before bytes are served. A new strict audit path (`record({ failOpen: false })`) also **retroactively
  hardens the Arc F transcript read**, which previously used the fail-open path. Operator/owner human
  turns are restricted to text (`artifact_ref` rejected). New env: `AI_ARTIFACT_MAX_IMAGE_BYTES`,
  `AI_ARTIFACT_MAX_DOCUMENT_BYTES`, `AI_ARTIFACT_MAX_PARTS_PER_MESSAGE`. Guardrails scan text only — text
  rendered inside an image/PDF is **not** scanned (a documented OWASP LLM01 residual; contained by channel
  separation, never claimed eliminated). No new migration (the Arc A `AiArtifact` schema was laid whole).
- AI capability layer — assistant registry admin + runtime application + human takeover / operator review
  (Track C, Arc F). **Assistant registry admin** (`admin/ai/assistants`, SUPER_ADMIN, bearer-only):
  create / publish an **immutable** version / in-place `enabled`+`displayName` patch (mutations are
  step-up + audited), plus role-gated list (latest-per-slug) / get. **Runtime application** of the bound
  assistant: the `enabled` kill-switch gates binding (`400`), run creation (producer `409`), and execution
  (terminal `assistant_disabled`); the
  `systemPrompt` becomes the trusted `system` instruction (the code-owned structural boundary policy is
  always appended — the Arc D boundary is never weakened); `modelSelection` freezes the run model
  credential-gated across `[modelSlug, ...fallback]`, and a pinned uncredentialed model fails run creation
  `503 model_not_configured` (never a silent `mock` downgrade); `toolAllowlist` is unchanged from Arc E.
  **Ownership fence activated (ADR-049):** each run freezes the conversation's `ownershipGeneration`; a
  human takeover increments it, and the worker refuses to write once it moves — at preflight, a loop-top
  early exit, and an authoritative in-tx fence on every durable write — terminalizing
  `cancelled`/`superseded_by_human` with no stale transcript/step/terminal row. **Takeover / release /
  transcript / operator-message** (bearer; owner or cross-user SUPER_ADMIN operator; API keys `401`;
  not-visible `404`): take control also supersedes unleased bot runs + voids their pending approvals under
  the shared approval-driven lock (a later decision is a `409` non-effect); an operator turn requires
  currently holding control (`409` else) and is a `role=ASSISTANT` message authored `OPERATOR`
  (cross-user) / `USER` (owner). The **owner may always reclaim/release their own conversation**; a
  different SUPER_ADMIN on a held conversation gets `409`. A **cross-user operator** needs step-up
  freshness (`403 STEP_UP_REQUIRED`) **and** a bounded reason/ticket ref on every action incl. the
  transcript read (via the `x-amcore-operator-reason` header, not a query param). **Privacy posture
  (accepted):** a SUPER_ADMIN can read a user's private AI transcript cross-user — gated by step-up + a
  mandatory reason and **audited** (`ai.conversation.transcript_accessed`, fail-closed before serving);
  owner reads are not audited. **Content-free everywhere:** message/prompt/reason text never enters
  audit/logs/metrics — audits (`ai.conversation.taken_over`/`released`/`operator_message`/
  `transcript_accessed`, `ai.assistant.*`, per-approval `ai.approval.expired`) carry only bounded
  ids/codes; the operator reason (body + header) and message `content` are redacted in the Pino serializer
  **and** the source-side `sanitizeHeaders()`; metrics
  (`amcore_ai_conversation_control_total{action,actor_role,role}`, `amcore_ai_assistant_admin_total{action,role}`)
  carry only bounded labels. New audit targets `AI_ASSISTANT`/`AI_CONVERSATION`; no new env var (cross-user
  step-up reuses `STEP_UP_MAX_AGE_SECONDS`). No product bot ships; process-role split keeps the whole
  surface web-only (worker owns only the fence).
- AI capability layer — self-hosted tool loop + human-in-the-loop approvals (Track C, Arc E). Turns the
  Arc C single-shot executor into a **bounded, durable, worker-executed agent loop** over **code-owned
  tools**, gating SENSITIVE/DESTRUCTIVE calls behind a **durable human approval**. No product tools ship
  — only the reusable engine + one SAFE reference tool (`current_time`); the default assistant tool
  allowlist is empty, so a fresh starter is never autonomously tool-capable. **The SDK never executes
  tools** — the gateway only returns the model's requested call; a tool runs **only** host-side in the
  worker after its `AiToolInvocation` is persisted. **Process roles (ADR-041):** the tool registry, the
  loop executor + host-side dispatcher, the approval parker, and the approval-expiry `@Cron` are
  **worker-only**; the approval HTTP surface + cancel-while-waiting are **web-only** — neither leaks into
  the other DI graph (process-role e2e gate). The loop offers only tools that are BOTH registered AND on
  the conversation assistant's `toolAllowlist`, allows **at most one tool call per provider step** (0 →
  `COMPLETED`; 1 SAFE → execute host-side + continue; 1 non-SAFE → park; `>1` → `too_many_tool_calls`;
  unknown/not-allowlisted → `tool_not_allowed`), is bounded by `AI_TOOL_LOOP_MAX_STEPS` provider steps
  (`tool_loop_exhausted`) + the run deadline + a per-step lease renewal, and ledgers **one
  `AiUsageLedger` row per provider call**. Each tool result **re-enters the model as untrusted data**
  through the same Arc D salted boundary and the output guard runs every step over the user **and**
  tool-result markers (indirect injection mitigated, never eliminated); crash-safe resume reconstructs
  from Postgres and never re-runs an applied invocation. A non-SAFE call **parks** the run
  (`RUNNING → WAITING_APPROVAL`, lease released) with `AiApproval(PENDING)` +
  `AiToolInvocation(AWAITING_APPROVAL)`; the **owner** approves/rejects, the run re-queues without
  consuming a retry attempt, and the resumed worker executes the approved tool (its `APPROVED →
EXECUTING` CAS is the sole gate for a non-SAFE tool) or feeds a fixed rejection notice. A worker-only `@Cron` sweep expires overdue approvals
  (`FOR UPDATE SKIP LOCKED`, DB-owned): the run's own deadline → `EXPIRED` (`deadline_exceeded`), the
  approval TTL only → `FAILED` (`approval_expired`); cancel-while-waiting terminalizes the run
  `CANCELLED` and voids the gate. Endpoints (bearer, owner-scoped, 404 on not-owned): `GET /ai/approvals`
  (`?status=`), `POST /ai/approvals/:id/decision` (`{ decision, reason? }`; idempotent same-decision
  `200`, conflicting/stale `409`); `GET /ai/runs/:id` gains a `pendingApprovalId` hint. Content-free
  audit: the **approval lifecycle** (`ai.approval.requested`/`approved`/`rejected`/`expired`) is written
  **in the same transaction** as its state-change CAS (security evidence — a committed decision/park/
  expiry can never lack its row); **tool-execution** audit (`ai.tool.invoked`/`execution_failed`) is
  best-effort. Targets `AI_TOOL_INVOCATION`/`AI_APPROVAL`; allowlisted metadata only — never
  args/results/prompts/reason text. Plus bounded metrics
  (`amcore_ai_tool_invocations_total{tool_id,risk_class,outcome}`, `amcore_ai_approvals_total{kind,state}`,
  `amcore_ai_tool_loop_steps`). New env: `AI_TOOL_LOOP_MAX_STEPS`, `AI_TOOL_EXECUTION_TIMEOUT_MS`,
  `AI_APPROVAL_TTL_MS`. See [`docs/ai/README.md`](docs/ai/README.md).
- AI capability layer — prompt-injection guardrail baseline (Track C, Arc D). Defense-in-depth
  containment per OWASP LLM01, applied by the worker around every run: a **structural trust boundary**
  (a code-owned trusted `system` instruction + the untrusted user turn JSON-encoded in a salted
  `<amcore:user-data-{nonce}>` container with `<`/`>`/`&` escaped, so a forged closing marker can
  never appear as a token; the nonce is collision-hardening, not a secret; provider-agnostic
  `system`+`messages` only), deterministic **low-false-positive input/output guards**, and a **safe
  refusal**. The input guard is gated by `AI_GUARDRAIL_INPUT_MODE` (`off` | `flag` default | `block`)
  and hard-blocks only an attack on AMCore's own envelope/markers — generic jailbreak phrasing merely
  flags, so a benign prompt that discusses/quotes injection is never blocked; the output guard (always
  on) discards a leaked/disclosing model output before persistence; oversized input
  (`AI_GUARDRAIL_MAX_INPUT_CHARS`) is refused. A guardrail block is a terminal, non-retryable `FAILED`
  run with a bounded `terminalReasonCode` (`guardrail_input_blocked` / `guardrail_output_blocked` /
  `guardrail_input_too_large`) plus a fixed canned refusal turn (`role=ASSISTANT`, author `SYSTEM`,
  redaction-classified) and content-free `GUARDRAIL_CHECK`/`OUTPUT_VALIDATION`/`REFUSAL` steps. A
  small, in-repo, license-clean adversarial corpus drives the guards as a **regression signal, not a
  security guarantee** — prompt injection is mitigated and contained, never eliminated; indirect
  injection via tools/files is deferred to later arcs that reuse this boundary. Content-free telemetry
  adds `amcore_ai_guardrail_checks_total{stage,verdict,role}` (no prompt/output/marker/category ever a
  label). New env: `AI_GUARDRAIL_INPUT_MODE`, `AI_GUARDRAIL_MAX_INPUT_CHARS`.
- AI capability layer — durable runs + run API (Track C, Arc C). Wires the `ModelGateway` into a
  worker-only durable run engine and a bearer-authenticated HTTP surface. **Process roles
  (ADR-041):** the **web** role creates/reads runs and hosts the SSE stream; the **worker** role is
  the only one that calls a provider — `ModelGateway`, the SDK adapters, the executor, the BullMQ
  processor, and the recovery cron are absent from the web DI graph (enforced by a process-role e2e
  gate). **Durability (ADR-052 pattern):** BullMQ is a wake hint; Postgres owns the run state
  machine, the 10-minute lease, the retry schedule (`maxAttempts` = 3, exponential backoff + jitter;
  the gateway `retryable` flag decides retry vs terminal, SDK retry stays disabled), and a
  per-replica recovery cron + expired-lease reaper (a lost wake is still drained). A claimed run
  runs one `generateText` call, then finalizes the assistant `AiMessage` + bounded `AiRunStep`s + a
  run-attributed `AiUsageLedger` row + the terminal-status CAS in **one transaction** — so the
  provider effect is **at-least-once** but the durable outcome is **exactly-once** (success is never
  faked without a durable transcript + ledger). Endpoints (bearer, owner-scoped by
  `conversation.ownerUserId`, 404 on not-owned): `POST /ai/conversations`, `GET
/ai/conversations/:id`, `POST /ai/runs` (idempotent on `(conversationId, idempotencyKey)`), `GET
/ai/runs/:id`, `GET /ai/runs` (keyset cursor, newest first), `POST /ai/runs/:id/cancel`
  (cooperative), and `GET /ai/runs/:id/stream` — a **status-only** SSE stream (ADR-053 primitives,
  AI-scoped copy) that emits content-free `{ eventId, runId, status, reason }` hints to **refetch**
  the run; **not token streaming**, at-most-once across replicas via Redis Pub/Sub, no sticky
  sessions. New env (all optional): `AI_REALTIME_NAMESPACE`, `AI_REALTIME_HEARTBEAT_MS`,
  `AI_REALTIME_MAX_PER_USER`, `AI_REALTIME_MAX_CONNECTIONS`, `AI_REALTIME_QUEUE_DEPTH`,
  `AI_REALTIME_MAX_STREAM_LIFETIME_MS`, `AI_REALTIME_PUBLISH_TIMEOUT_MS`,
  `AI_REALTIME_MAX_INFLIGHT_PUBLISH`. New content-free metrics: `amcore_ai_run_realtime_connections`,
  `amcore_ai_run_realtime_publish_total`, `amcore_ai_run_realtime_events_total`. See
  [`docs/ai/README.md`](docs/ai/README.md).

- AI capability layer — runtime gateway (Track C, Arc B). A provider-agnostic `ModelGateway`
  over the Vercel AI SDK backed by the DB-backed catalog registry. `generateText` runs
  non-streaming text over the resolved model — an explicit slug or the **credential-gated
  default** (the `isDefault` model when its provider has a key, else the key-less `mock`, so a
  fresh fork works out of the box). `generateObject` adds **capability-gated** structured output
  validated against a Zod schema (real `response_format: json_schema` for OpenAI-compatible
  providers). Ships a deterministic `mock` plus two SDK adapters: Anthropic, and one
  OpenAI-compatible adapter serving OpenAI, OpenRouter, Yandex AI Studio, and any compatible
  endpoint — **per-family base URL and auth are code-owned** (Yandex uses an `Api-Key` header) and
  a catalog `baseUrl` is honored only for the generic compatible type, so a tampered row cannot
  redirect a credential. A row's logical `credentialSlot` resolves to a fixed env key through a
  code-owned allowlist (never a raw `process.env` index). Provider failures normalize to a bounded
  machine-readable taxonomy with a `retryable` flag (the SDK's own retry is disabled — retry is
  Postgres-owned at the durable-run layer). Each successful generation appends an `AiUsageLedger`
  row and increments content-free metrics (`amcore_ai_generations_total`, `amcore_ai_tokens_total`);
  no prompt/response content, model slug, or credential is ever a metric label or log field. New
  env: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `YANDEX_API_KEY`,
  `AI_OPENAI_COMPATIBLE_API_KEY`, `AI_REQUEST_TIMEOUT_MS`, `AI_CATALOG_CACHE_TTL_SECONDS` (all
  optional). The gateway is not yet exposed over HTTP — the run worker and run API arrive in a later
  arc. See [`docs/ai/README.md`](docs/ai/README.md).

- AI capability layer — foundation (Track C, Arc A). A provider-agnostic AI control plane
  on its own `ai` Postgres schema. This first arc ships **persistence and shared contracts
  only — no runtime provider call yet**. Persistence: a DB-backed, admin-manageable catalog
  (`AiProvider` / `AiModel` / `AiModelPolicy` / `AiAssistant`) where provider `type` is a
  closed enum but capabilities/modalities are open bounded strings, and a provider references
  a logical `credentialSlot` (resolved through a code-owned allowlist, never a raw env name —
  no secret is stored); durable `AiConversation` (with a monotonic takeover fence) /
  `AiMessage` transcript; `AiRun` (a Postgres-owned state machine with inert lease/retry
  columns reused from the notification durability pattern) / `AiRunStep`; `AiToolInvocation` /
  `AiApproval` for the self-hosted tool loop + human-in-the-loop; `AiArtifact` (multimodal,
  trust-tagged); and `AiUsageLedger` (an authoritative snapshot/no-FK accounting record that
  survives user/org/model deletion). Shared Zod contracts (`ai-common`, `ai-enums`,
  `ai-catalog`, `ai-assistants`, `ai-runs`) cover the catalog admin surface, the bounded
  capability map, a precision-safe decimal-string cost, lowercase wire enums, and the
  multimodal content-part contract. `db:seed` seeds the intended shape (enabled `mock` +
  Claude default + disabled OpenAI/OpenRouter/Yandex/OpenAI-compatible examples) so a fork
  sees it without live keys. The runtime gateway, durable run worker, guardrails, tool loop,
  and human takeover have since shipped in Arcs B–F; multimodal routing remains a later arc. See
  [`docs/ai/README.md`](docs/ai/README.md). Also fixes the Prisma 7 seed-client construction
  (driver adapter) so `db:seed` runs.

- Telegram notification channel (notifications Arc D). A third external channel
  alongside in-app and email. A bearer user issues a one-time deep link
  (`POST /notifications/telegram/link`), opens the bot and presses **Start**; an inbound
  webhook (`POST /webhooks/telegram`, authenticated by a constant-time
  `X-Telegram-Bot-Api-Secret-Token` header — a new verifier family on the ADR-044
  primitive) binds the chat to the account in one transaction with durable `update_id`
  dedupe (effect-once), a one-time hashed token consumed only on a fully successful bind,
  and never silently moving a chat owned by another account. `GET /notifications/telegram/
connection` reports status; `DELETE …/connection` unlinks (cancelling pending
  deliveries). Outbound delivery is drained by the existing worker-only dispatcher through
  a direct Bot API client (plain text, no `parse_mode`); an unlinked user is an observable
  `SKIPPED telegram_not_linked` (never a retry storm), a blocked/chat-not-found destination
  fences the connection, and a `429 retry_after` is honored as a retry **floor** (clamped
  to 24h, never the 15-min cap). Opt-in via config; `apps/web` stays a stub (the deep link
  is returned as a string). Deploy registers the webhook once with
  `node dist/cli/telegram-setup.js`. See
  [`docs/notifications/README.md`](docs/notifications/README.md),
  [`docs/operations/webhooks.md`](docs/operations/webhooks.md), and
  [`docs/operations/deployment.md`](docs/operations/deployment.md).

- Realtime in-app notification stream (notifications Arc C). A bearer-authenticated
  Server-Sent Events endpoint `GET /notifications/stream` pushes a content-free hint
  (`created` / `read` / `archived` / `unread_changed`) whenever the recipient's feed
  changes, so a client refreshes without polling — Postgres stays the source of truth
  and every event means "refetch". Cross-replica fan-out runs over an environment- and
  version-namespaced Redis Pub/Sub channel with one dedicated subscriber per web
  replica and **no sticky sessions**; delivery is at-most-once and a dropped hint is
  recovered by the next reconnect refetch. The endpoint is a manual bounded writer (not
  `@Sse`): admission is enforced before any bytes (per-user cap → 429, global
  per-process cap → 503), the stream closes at access-token expiry (bounded by a server
  cap), a slow consumer is disconnected on write-buffer overflow, and the access token
  is sent via the `Authorization` header (never the URL). Tunable via
  `NOTIFICATIONS_REALTIME_*` env vars — deployments sharing one Redis must set a distinct
  `NOTIFICATIONS_REALTIME_NAMESPACE`. No JS client ships (`apps/web` stays a stub); the
  documented client contract and proxy/HTTP-2 guidance are in
  [`docs/notifications/README.md`](docs/notifications/README.md) and
  [`docs/operations/deployment.md`](docs/operations/deployment.md).
- Durable external notification delivery (notifications Arc B). A worker-only
  dispatcher drains `PENDING` deliveries with a Postgres `FOR UPDATE SKIP LOCKED`
  claim, leases each attempt, and owns the retry schedule and immutable attempt
  history — BullMQ is only a one-attempt wake hint, and a recovery `@Cron` (on
  every replica, not singleton-locked) drains a delivery whose wake was lost or
  that came from `notifyTx`. Finalize is a `(id, leaseToken)` compare-and-set, so
  a stale lease holder can never overwrite newer state; an expired lease is
  reaped (`ABANDONED` attempt → reschedule or fail). Ships the **email channel**:
  a worker-only adapter over `EmailService.send()` with a stable provider
  idempotency key (`notification-delivery:<id>`) that never enqueues the email
  queue, sent to a **verified** account-email destination only (an unverified
  address yields a `SKIPPED` delivery, never a retried `PENDING`). Adds a daily
  worker-only retention sweep (archived −30d, read −90d, unread −180d, finished
  attempts −30d) that never deletes a notification with an active delivery.
  First production definition: `account.password_changed` (security; in-app +
  email, both mandatory).
- Reusable notifications subsystem (in-app surface). Own `notifications`
  Postgres schema with a canonical per-user `Notification`, per-target
  `NotificationDelivery`, and immutable `NotificationDeliveryAttempt`;
  in-app delivery is inserted `DELIVERED` in the same database transaction as
  the canonical row, so the feed never depends on a worker. Bearer-authenticated
  HTTP surface for the recipient-scoped feed (cursor `(createdAt DESC, id DESC)`,
  no `total`), unread count, mark-read / mark-all-read / archive (idempotent),
  capabilities, per-`(category, channel)` preferences, and the master toggle
  (`PATCH /notifications/settings`). Internal `NotificationsService.notify()`
  and transaction-aware `notifyTx(tx, …)` are the only ways to create a
  notification — there is no public create endpoint. Required namespaced
  idempotency key with a stored payload fingerprint: a same-key retry with a
  matching fingerprint replays the existing row, a mismatching fingerprint
  fails stably. Definitions are code-owned and declare payload schema +
  default / mandatory channels + content classification + a localized
  `renderInApp`; titles and bodies are rendered server-side from the structured
  payload in the recipient's current `User.locale` at feed read time. (Email
  delivery shipped in Arc B, realtime SSE fan-out in Arc C, and the Telegram
  channel in Arc D — all above; Web Push and the triggered follow-ons remain
  future work.)
  Fork-facing guide: [`docs/notifications/README.md`](docs/notifications/README.md).
- Backend Architecture & Conventions guide
  (`docs/backend/architecture-and-conventions.md`): the end-to-end recipe for
  adding a module — boundaries, shared Zod contracts, process-role composition,
  the external-state fencing pattern, and the required OpenAPI/process-role tests.
- Explicit request-body size limit of 100 000 bytes (decimal) for JSON and
  urlencoded bodies, applied globally — including raw-body webhook routes — and
  shared by the production and e2e bootstraps so the limit is identical in both.
  The limit is measured against the decoded body (after any `Content-Encoding`
  inflation), not the wire size. An oversized body is rejected before route
  guards run (so a webhook signature is never evaluated for a too-large payload)
  and surfaces as `413 Payload Too Large` with a stable `PAYLOAD_TOO_LARGE` error
  code instead of a generic 500. Signature verification is unaffected — the
  verifier hashes `req.rawBody`, the decoded body buffer; multipart uploads keep
  their own Multer limit.
- Every public endpoint now documents its success response body and status code
  in the OpenAPI spec (`/docs`). Responses are declared with `@ZodResponse`, which
  keeps the runtime serialization, the TypeScript return type, and the generated
  schema in sync from a single source; a generated-spec test fails if a new
  handler ships without a typed success response.
- User locale is now resolved at registration and editable afterwards. `POST
/auth/register` accepts an optional `locale` (`ru`/`en`) and, when it is
  omitted, negotiates the best supported language from the `Accept-Language`
  header before falling back to the default. New OAuth users are seeded the same
  way from the language negotiated when the login flow started (an existing
  user's stored preference is never overwritten).
- `PATCH /auth/me` (Bearer only) to update the current user's `name`, `locale`,
  and `timezone`. Only supplied fields change; `timezone` is validated as an IANA
  zone and an explicit stored `locale` always wins over `Accept-Language`
  thereafter.

### Changed

- Hardened the mock email provider to log metadata only, avoiding rendered HTML
  or plaintext previews that could contain secret token URLs.
- The `account.password_changed` security alert now also delivers to Telegram for a
  linked user (Arc D), as an **optional, non-mandatory** default channel — generic
  plain-text, disableable in preferences, and a no-op (`SKIPPED`) for an unlinked user.
  In-app and email remain mandatory and unchanged.
- Password reset now marks the account email **verified** in the same
  transaction as the password update: a successful reset proves control of the
  account mailbox (the single-use token was delivered there and returned), per
  OWASP Forgot Password / NIST 800-63B. The reset token is also consumed
  atomically (a guarded conditional update), so two concurrent resets cannot both
  succeed on one single-use token. The password-changed confirmation is now
  emitted through the durable notifications subsystem (`account.password_changed`)
  instead of a one-off queued email; the standalone `PASSWORD_CHANGED` email
  template/path was retired (`welcome` is now the only queued email template).
- API production build no longer compiles test artifacts into `dist` (and thus
  the runtime image): `.swcrc` now excludes `*.spec.ts`, `*-spec.ts`, `__tests__`,
  and `__mocks__` (SWC ignores the `tsconfig.build.json` excludes). Removed the
  redundant `@types/uuid` (uuid v13 ships its own types).
- Bumped `zod` (4.3 → 4.4) and `sharp` (0.34 → 0.35). No runtime behavior change
  in AMCore: the env-schema `z.preprocess` helpers now annotate the stable
  `z.ZodType` base (zod 4.4 renamed the internal `ZodPipe` wrapper to
  `ZodPreprocess`, PR #5929), and the `sharp` image processor imports the
  `Metadata`/`Sharp` types by name (sharp 0.35 dropped the default-import
  namespace). **Note for forks:** sharp 0.35 requires Node.js ≥ 20.9.0 (AMCore
  already targets Node 22).

### Fixed

- Concurrent avatar uploads/deletes for the same user no longer corrupt storage.
  A monotonic per-user generation (`User.avatarGeneration`) fences every avatar
  mutation: the publish/delete is a conditional update that only lands while the
  stored generation is older, and a mutation only sweeps versions strictly older
  than its own. So a request that lost the race can neither overwrite the newer
  `avatarUrl` nor delete the live version — previously one upload's cleanup could
  delete the version another upload just published, leaving `avatarUrl` pointing at
  deleted storage. A per-user Redis lock serializes the common case; under
  contention, a lost race, or a Redis outage the request fails closed with a
  retriable `503` (`AVATAR_LOCKED`).
- Sign in with Apple now works end-to-end on the web. Apple uses
  `response_mode=form_post` and POSTs the callback, but only a GET callback
  existed (the POST 404'd) and the `SameSite=Lax` binding cookie was never sent
  on Apple's cross-site POST. Added a `POST /auth/oauth/:provider/callback`
  sharing one handler with the GET path, a dedicated `SameSite=None; Secure`
  binding cookie scoped to the Apple callback path, and first-login display-name
  capture from Apple's `user` field. Other providers are unchanged.
- Corrected auth token-verification and password-reset entropy documentation,
  avatar storage/media/API architecture documentation, and stale version,
  SHA-256, and media module comments.
- Reconciled `docs/auth/email-auth.md` with runtime: registration returns
  `201 Created` (not `200`), `GET /auth/me` wraps the user in a `user` envelope,
  invalid reset/verify tokens return `401` (not `400`), and the response examples
  no longer show a non-returned `systemRole` field.

### Security

- Closed two code-scanning findings on the security tooling rather than the app.
  `yaml` is pinned to 2.8.3 on the 2.x line (CVE-2026-33532 stack-overflow DoS;
  `lint-staged` still resolved 2.8.2, dev-only). The production Docker **runner**
  stage no longer inherits Corepack/pnpm (`FROM node:22-slim` instead of `base`):
  the container only runs `node dist/main.js`, and the one-shot migration runs the
  Prisma binary from the self-contained bundle, so pnpm is never used at runtime.
  This removes Corepack's bundled `undici` (CVE-2026-12151) from the shipped image
  and trims its attack surface. Verified on the built image: no Corepack pnpm
  cache, no runnable pnpm, and no `undici` package present.
- Resolved the 2026-06-20 transitive-advisory batch via `pnpm-workspace.yaml`
  overrides, all within the parents' declared ranges: `multer` 2.2.0
  (`@nestjs/platform-express`), `form-data` 4.0.6 (`axios`), `hono` 4.12.25,
  `vite` 7.3.5, and the dev/build-only `undici` 7.28.0 (`testcontainers`),
  `piscina` 4.9.3 (`@swc/cli` / `@nestjs/cli`), `@babel/core` 7.29.6. `js-yaml`
  was pinned to 4.2.0 on the 4.x line only (GHSA-h67p-54hq-rp68) at the time, since
  no fix existed yet for the dev-only 3.x consumer (`@istanbuljs/load-nyc-config`,
  coverage tooling). The later CVE-2026-53550 follow-up (see `[Unreleased] >
Security` above) now also pins 3.x to the backported `3.15.0` fix.
- Bumped the `protobufjs` override to 7.6.3 and `tmp` to 0.2.7, closing three
  transitive advisories (two high, one medium). `protobufjs` stays on the 7.x
  line its parents require (`@nestjs/terminus` > `@grpc/grpc-js`, and the dev-only
  `testcontainers` > `dockerode`); `tmp` is dev-only via `testcontainers`.
- Resolved transitive dependency advisories (`protobufjs`, `tmp`, `fast-uri`,
  `rollup`, `lodash`, `brace-expansion`, `picomatch`) by materializing pnpm
  version overrides. The overrides were previously declared under
  `package.json` `pnpm.overrides`, which pnpm 11 silently ignores; they now live
  in `pnpm-workspace.yaml` and are reflected in the lockfile. `brace-expansion`
  is pinned per major line (v1/v5) so the patched v5 is not forced onto v1
  consumers.
- Upgraded `next` to 16.2.9 and `next-intl` to 4.13.0, closing the Next.js
  advisories (middleware/proxy bypass, SSRF, XSS, cache poisoning, DoS) and the
  `next-intl` open-redirect / prototype-pollution advisories.
- Bumped `uuid` to 13.0.2 and the `protobufjs` override to 7.5.8 (newer advisory
  than the previous 7.5.6 pin). Forced the dev-only `uuid@10` (testcontainers)
  to the patched 11.1.1.
- Patched remaining transitive advisories via overrides: `@grpc/grpc-js` 1.14.4,
  `hono` 4.12.21, `@hono/node-server` 1.19.13, `postcss` 8.5.14, `ws` 8.21.0,
  `ajv` 8.20.0, `qs` 6.15.2, `esbuild` 0.28.1; and upgraded `turbo` to 2.9.18.
  Overrides are scoped to the vulnerable major so safe coexisting majors are
  untouched.

## [0.1.0] - 2026-06-12

First tagged release and baseline for SemVer versioning. Captures the Track A
production-readiness work and the platform foundation built so far.

### Added

- **Storage Service:**
  - Cloud-agnostic `StorageService` facade with `StorageProvider` contract
  - Drivers: S3-compatible production provider, local filesystem dev provider, in-memory test provider
  - S3 compatibility for AWS S3, Cloudflare R2, DigitalOcean Spaces, Yandex Object Storage, and Backblaze B2
  - AWS SDK checksum mode `WHEN_REQUIRED` for non-AWS compatibility
  - Public URL and signed URL support with capability checks
  - Private-by-default uploads; `UploadResult` deliberately carries no guaranteed URL
  - Object-key guard: traversal, leading slash, backslash, control chars, empty keys, and overlong keys rejected
  - `deleteMany()` S3 chunking with aggregate partial-failure exception
  - `FileValidationPipe` with magic-byte validation and presets for avatars, images, and documents
  - SVG rejected from image presets by default
  - Opt-in storage readiness check via `STORAGE_HEALTH_ENABLED`
  - App-mediated download primitive for authorized consumers
  - `POST /auth/me/avatar` and `DELETE /auth/me/avatar` public-read example consumer
  - `docs/storage/` user-facing storage guide
- **OAuth 2.0 / OIDC — Social Login & Account Linking:**
  - `openid-client` v6 (panva) — industry standard, zero transitive deps
  - **Google** provider — OIDC via discovery, PKCE (S256), ID token validation
  - **GitHub** provider — OAuth 2.0, verified primary email via `/user/emails`
  - **Apple** provider — Sign In with Apple, dynamic JWT client secret (P8 key + jose)
  - **Telegram** provider — OIDC, link-only (no email), phone number from ID token
  - Account linking: `GET /auth/oauth/:provider/link` for authenticated users
  - OAuth state + PKCE stored in Redis (TTL 5 min, one-time use, CSRF-protected)
  - Provider factory pattern: providers auto-disabled when env vars missing
  - `GET /auth/oauth/providers` — returns only configured providers
  - `OAUTH_ACCOUNT_ALREADY_LINKED` error code in shared package
  - 14 E2E tests: redirect flow, state validation, new/existing users, email matching, replay prevention
  - 23 unit tests across 5 provider files
- **Auth Documentation:**
  - `docs/auth/README.md` — overview and 30-second mental model
  - `docs/auth/concepts.md` — tokens, sessions, security model
  - `docs/auth/email-auth.md` — register, login, password reset, email verification
  - `docs/auth/sessions.md` — token rotation, session management
  - `docs/auth/oauth.md` — OAuth flows, all 4 providers, account linking
  - `docs/auth/rbac.md` — system roles, org permissions, CASL, caching
  - `docs/auth/api-keys.md` — scopes, create, revoke, security notes
  - `docs/auth/reference.md` — all endpoints, error codes, environment variables

### Added (previous unreleased)

- **RBAC (Role-Based Access Control):**
  - System roles: `USER` / `SUPER_ADMIN` stored in JWT
  - Organization-scoped permissions via CASL + DB-backed roles/permissions
  - `PermissionsCacheService` — Redis cache with `aclVersion`-based invalidation
  - `AbilityFactory` — builds CASL AppAbility with JSON condition interpolation
  - Single `AuthenticationGuard` — JWT → ApiKey → ability build in correct order
  - `@CheckPolicies()`, `@SystemRoles()`, `@Auth()` decorators
  - Organizations module: create, invite members, switch context, role management
  - Admin module: list users/orgs, promote to SUPER_ADMIN (`/admin/*`)
  - Bull Board dashboard protected with `@SystemRoles(SystemRole.SuperAdmin)`
  - Prisma seed: system roles + permissions (`pnpm db:seed`)
  - `docs/authorization.md` — user-facing authorization guide
- **Login Brute-Force Protection:**
  - `LoginRateLimiterService` — Redis-based, no external rate-limit packages
  - Per-IP: 100 failed attempts per 24 hours
  - Per-email+IP: 5 failed attempts per 1 hour → 15-minute block
  - Counters reset on successful login
- **API Key Authentication:**
  - Dual-token format: `amcore_live_{shortToken}_{longToken}`
  - `shortToken` stored in plaintext for O(1) DB lookup; `longToken` SHA-256 hashed
  - Scopes: `action:subject` format, effective = user permissions ∩ key scopes
  - Lazy `lastUsedAt` update via Redis gate (avoids hot row contention)
  - `POST/GET/DELETE /api-keys` — user manages own keys
  - `ApiKeyGuard` — parses `Authorization: Bearer amcore_live_...`, verifies, populates request.user
  - Expired API keys included in nightly `CleanupService` run
  - 15 unit tests, 7 E2E tests
- **Scheduled Tasks:**
  - `CleanupService` — nightly cron at 02:00 UTC
  - Deletes expired sessions, password reset tokens, email verification tokens, and API keys
  - `POST /admin/cleanup` — manual trigger for SUPER_ADMIN
  - Logs deleted counts per table
- **Queue Infrastructure (BullMQ):**
  - Multiple queues: `default` + `email`
  - Default job options: 3 attempts, exponential backoff, auto-cleanup
  - Bull Board dashboard at `/admin/queues`
  - `QueueService` with typed job dispatch
- **Email Service (Resend + React Email):**
  - Provider pattern: `ResendProvider` (prod) / `MockProvider` (dev/test)
  - 4 React Email templates: welcome, password-reset, email-verification, password-changed
  - FormatJS i18n (RU/EN) with ICU Message Format
  - Async dispatch via BullMQ (3 attempts, exponential backoff)
  - Two-framework testing: Jest for logic, Vitest for real template rendering
- **Redis Caching:**
  - `UserCacheService` — cache-aside, 10 min TTL, 50-100x faster auth
  - Distributed locking (stampede protection)
  - Tag-based invalidation (Redis Sets, not `KEYS *`)
  - Null caching (60 s TTL for not-found users)
- **Health Checks:**
  - `GET /health` — DB + Redis + disk + memory
  - `GET /health/startup` — DB + Redis (startup probe)
  - `GET /health/ready` — DB + Redis + disk + memory 1 GB (readiness probe)
  - `GET /health/live` — memory 1.5 GB only (liveness probe, no external deps)
  - Custom `PrismaHealthIndicator` and `RedisHealthIndicator`
- **E2E Testing Infrastructure:**
  - Testcontainers: real PostgreSQL 16 + Redis 7 per test suite
  - 5 suites: auth (42), organizations (10), admin (7), api-keys (7), oauth (14)

### Added (initial foundation)

- **Phase 0: Foundation**
  - Monorepo setup with pnpm workspaces + Turborepo
  - NestJS 10 backend with modular architecture
  - Next.js 16 frontend with App Router and React Compiler
  - PostgreSQL 16 with Prisma 6 ORM (multi-schema: core, fitness, finance, subscriptions)
  - Redis integration for caching and sessions
  - JWT authentication with refresh tokens (rotation, httpOnly cookie)
  - User registration and login endpoints
  - Session management (list, revoke, revoke all)
  - Password reset flow (forgot-password → reset-password)
  - Email verification flow (verify-email → resend-verification)
  - Rate limiting for auth operations (3/hour per email via Redis)
  - Account enumeration prevention
  - Environment variable validation with Zod (crashes fast on bad config)
  - 3-layer exception filters: `AllExceptionsFilter`, `PrismaClientExceptionFilter`, `HttpExceptionFilter`
  - Domain exceptions: `AppException`, `NotFoundException`, `ConflictException`, `BusinessRuleViolationException`
  - Structured logging with Pino: correlation ID, GDPR IP anonymization, sensitive data redaction
  - Graceful shutdown (SIGTERM/SIGINT, log flush before exit)
  - Global rate limiting (10 req/s + 100 req/min)
  - Helmet, CORS, cookie parser
  - Swagger/OpenAPI at `/docs`
  - Feature-Sliced Design (FSD) frontend architecture
  - Tailwind CSS 4 + shadcn/ui
  - Zustand for client state, TanStack Query for server state
  - Docker Compose for local development (multi-stage Dockerfile)
  - CI/CD pipeline (lint, typecheck, test, build — 4 parallel jobs)
  - Dependabot for automated dependency updates
  - ESLint + Prettier + Husky + lint-staged + commitlint

## 0.0.1 - 2026-01-27

### Added

- Initial repository setup
- Basic project structure
- README with project overview
- MIT License

---

[Unreleased]: https://github.com/alex-morozov84/AMCore/compare/v0.17.0...HEAD
[0.17.0]: https://github.com/alex-morozov84/AMCore/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/alex-morozov84/AMCore/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/alex-morozov84/AMCore/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/alex-morozov84/AMCore/compare/v0.13.4...v0.14.0
[0.13.4]: https://github.com/alex-morozov84/AMCore/compare/v0.13.3...v0.13.4
[0.13.3]: https://github.com/alex-morozov84/AMCore/compare/v0.13.2...v0.13.3
[0.13.2]: https://github.com/alex-morozov84/AMCore/compare/v0.13.1...v0.13.2
[0.13.1]: https://github.com/alex-morozov84/AMCore/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/alex-morozov84/AMCore/compare/v0.12.1...v0.13.0
[0.12.1]: https://github.com/alex-morozov84/AMCore/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/alex-morozov84/AMCore/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/alex-morozov84/AMCore/compare/v0.10.1...v0.11.0
[0.10.1]: https://github.com/alex-morozov84/AMCore/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/alex-morozov84/AMCore/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/alex-morozov84/AMCore/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/alex-morozov84/AMCore/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/alex-morozov84/AMCore/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/alex-morozov84/AMCore/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/alex-morozov84/AMCore/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/alex-morozov84/AMCore/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/alex-morozov84/AMCore/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/alex-morozov84/AMCore/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/alex-morozov84/AMCore/releases/tag/v0.1.0
