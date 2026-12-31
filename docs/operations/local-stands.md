# Local development, preview and browser tests

Managed stand startup shares a [local resource queue](local-resources.md) with builds and integration tests. If startup waits, check `pnpm resources` before looking for a record in the stand list.

Use managed commands when a checkout's ordinary `.env` points to a remote database
or another checkout is running. They create their own Postgres/Redis resources,
ports and configuration. Host package commands and ordinary `docker compose` retain
their manual environment semantics; these commands do not guard arbitrary shell
or database operations.

Managed API and worker services explicitly use `HEALTH_DISK_THRESHOLD_PERCENT=0.9`,
the existing API default. The resolved Compose model must retain this setting.
Ordinary API deployments keep their environment override; managed CI uses this
fixed setting to check disk headroom before dependency installation. See
[runner disk cleanup](ci-security.md#docker-e2e-disk-preparation).

[Use an AI provider on one local preview](stand-ai.md).

## Develop a configured product

Start Docker with Compose 5.5.0 or newer. Run `pnpm local` from the product
root. Wait for `Auto-update ready`, then open the product URL. The summary shows
the enabled administration pages, service addresses and stand commands. PostgreSQL is reachable only inside Docker.
Redis also has a loopback port.

The stand assigns local ports, prepares its database and keys, and loads system
data. A root `.env` is optional for this workflow. The stand preserves any
existing root `.env`.

Edit files in the same checkout. Compose Watch applies edits from `apps/web/src`,
`apps/web/messages`, `apps/web/public`, `apps/api/src` and `packages/shared/src`.
Web and API code update in place. Shared changes restart web, API and worker.
Compose watches only the source formats used there. In `public`, these are JS,
PNG and ICO files.
In the standard SWC setup, the API reports type errors for the shared API and
worker source. Both services still compile and reload their own runtime.
Managed Watch does not suppress the worker's checker when the fork uses Nest
CLI plugins or custom startup commands.

Use Watch only in a trusted local checkout. Keep source files in the checkout.
While Watch is running, avoid replacing a watched directory with a symbolic
link to a directory outside the checkout. Compose can copy files through that
link. Files it copies into `public` can be opened at the stand URL.
Keep private files outside watched directories. A Git ignore rule alone does
not exclude a file from live updates.

Press Ctrl+C in the launch terminal to stop Watch. The containers stay running.
Use `pnpm local status` from another terminal to inspect both states. After
stopping Watch, use `pnpm local down` to stop the containers and keep their data.

Restart with `pnpm local` after changing dependencies, Prisma or build settings.
If the command reports a source change during startup, run it again. Each
launch takes a fresh snapshot. The existing stand retains its URL, database
and keys when its product settings stay the same.

Before updating, stop Watch and run `pnpm local down`. Keep the checkout and
`.amcore`. Check [whether you can reuse the data](#reuse-data-after-an-update)
before starting the updated version.

Within a checkout, `pnpm local` selects a local database from these settings:

- The enabled site languages, their order, and the default site language.
- The mode and alias of the Operations Console and of product administration.
  An alias is a route segment such as `admin` or `manage`.
- The optional [local profile name](#connect-a-product-profile). Without one, the key stays unchanged.

Changing only the default language selects a separate database. Returning
to the previous settings reuses the previous database if you retained it.
Changes to code, themes, or CI keep the same database.
If access or mail capture changes, restore compatible settings or use a separate checkout.

When using a separate local HTTPS host, follow the browser trust instructions
below. For native watch mode, see [API development](../backend/api-build.md#development).

If the selected dataset has an unconfirmed build, `pnpm local` stops before
switching datasets. Check the [blocked build](local-resources.md#recover-after-an-interruption)
and the [stand record](#built-images-and-unresolved-builds) separately.

If a local switch is interrupted, run `pnpm local recover`. It releases the
dispatcher lock after the owning process and its child operations have exited.
It also clears interrupted startup locks that have no stand record.
If a stand still has an interrupted per-stand operation, recover its ID with
the stand recovery procedure below. Recovery preserves datasets unless you
explicitly request a purge through the stand recovery procedure.

### Reuse data after an update

1. Check `packages/shared/src/config/product-access.json` in the updated checkout.
   Fix a missing or invalid file there first. Changing the ID cannot repair it.
2. On restart, the saved snapshot must contain the same signup and organization
   creation settings, including the reasons for closure. Key order and whitespace
   between fields do not matter. With compatible settings, repeat the original
   command. Open the printed URL and verify a known record.
3. If the checkout file is valid but the saved file is missing (as in v0.15.0),
   unreadable or different, keep the original stand.
   Look for `Stand access changed or product-access.json is unreadable`.
   Stopping it with `down` retains data and does not change compatibility.
   Never edit the snapshot or manifest, relax access or
   run `--purge` to get past a refusal.
4. For independent data, run `pnpm local` in a separate checkout. For a development
   snapshot use `pnpm stand up --id sandbox-next` with an unused ID. For a review,
   [choose a compatible profile](#choose-a-profile) and use a new preview ID.
   New stands do not import your data.

To return to the original data, use the original checkout and compatible
version, settings and profile. Compare the migrations applied to that database
with the version's supported schema and [rollback limits](deployment.md#rollback).
There is no automatic database downgrade. If unsure, leave the old stand stopped.

### Stop repeated page reloads after a web restart

Use this workaround if a page keeps reloading after the development server
restarts. Check an existing tab and a fresh tab. Repeated document requests
while web stays running identify the symptom. The browser's Network panel can
also show `restart` or `reloadPage` messages on the `/_next/hmr` WebSocket.
See the [Next.js report](https://github.com/vercel/next.js/issues/100251).

1. Use a checkout dedicated to the affected stand. If other stands share its
   checkout, create a separate checkout and start a stand there. The new
   stand gets its own URL and data. Add `turbopackFileSystemCacheForDev: false`
   to the existing `experimental` object in `apps/web/next.config.ts` in the
   dedicated checkout. Keep the edit local. A rebuild takes the configuration
   from this file, so an edit inside a running container would be lost.
2. For `pnpm local` or a foreground preview, stop Compose Watch with Ctrl+C.
   For a managed Wi-Fi preview, run `pnpm stand down --id <stand-id>`.
   Rerun the original launch command with the same ID and profile. The command
   builds from a fresh snapshot of the checkout.
3. Keep a tab open through a managed restart. When web is ready, open the same
   page in a fresh tab and watch both for eight seconds. Expect at most one
   document request in the old tab and exactly one in the fresh tab. Neither
   tab should receive `restart` or `reloadPage`. Check six restarts.
4. Edit and restore a visible label. Both changes should appear in the open
   tab without a document request or either WebSocket message. Watch for
   eight more seconds after restoring the label.

The first page can take longer to open after web is ready. In one measured
login flow on Next.js 16.4.6, the median rose from 1.68 to 6.31 seconds.

After upgrading Next.js, repeat the restart and label checks on a disposable
stand with the override removed and with it applied. Check six restarts per
setting. If the default passes, remove the override from the affected checkout.
Stop and restart the stand as described in step 2. Repeat the tab and label
checks after the restart.

### Diagnose a slow development page with Request Insights

With Next.js 16.5, use a checkout dedicated to the experiment. Keep
the option local to that checkout.

1. Add `requestInsights: true` to the existing `experimental` object in
   `apps/web/next.config.ts`. Run `pnpm local` and wait for `Auto-update ready`.
2. Open the slow page in a fresh browser tab. Then open the same URL again.
   To compare a cold route with a warm route, start with a fresh stand and open
   the target page before visiting other product pages.
3. List the requests in Next.js DevTools under **Request Insights**, or run
   the following commands from the repository root. Set `dev_url` to the
   loopback address with the product port printed by `pnpm local`. Set
   `page_path` to the page's actual URL path, including any locale prefix.
   Replace `REQUEST_ID` with the ID of each completed HTML request in turn.

   ```bash
   dev_url=http://127.0.0.1:35575
   page_path=/en/login
   pnpm --filter web exec next experimental-request-insights list \
     --url "$dev_url" --route "$page_path" --sort start --json

   request_id=REQUEST_ID
   pnpm --filter web exec next experimental-request-insights get "$request_id" \
     --url "$dev_url" --json
   ```

4. Compare request duration, fetches and the rendering timeline. The spans can
   overlap. If the timeline leaves a long interval before rendering, check the
   same request in the web service log for route compilation and Next.js time.
5. Stop Watch with Ctrl+C and remove the temporary setting. If you have finished,
   run `pnpm local down`. Otherwise, rerun `pnpm local` with the restored setting.

For example, one AMCore run on `/en/login` took 26.47 seconds on the first
request and 253 milliseconds on the second. Both API fetches took under 90
milliseconds each. The web log showed route compilation and reported 25.0
seconds in Next.js on the first request. That points to cold framework work
as the first place to investigate. Use your own trace for your page.

See the [Next.js Request Insights guide](https://nextjs.org/docs/app/guides/request-insights)
for the browser view and CLI details.

### Local panel hostnames

A new stand uses each panel's configured alias for its separate HTTPS host.
For example, the Console alias `ops_team` becomes `ops-team` in a hostname
such as `ops-team.app-<stand-suffix>.localhost`. New Wi-Fi previews use
`ops-team-<stand-suffix>.local`. Reuse the printed address for an older stand.
The stand replaces underscores
with hyphens and removes trailing hyphens from the hostname label. In path mode
the same alias gives `/ops_team`. If two active hostnames would match, choose a
distinct alias before starting the stand. If the stand reports an invalid HTTPS
address, choose a different alias in that panel's placement settings. For
example, use `ops-team` for a separate host. Local hostname labels cannot
begin with the reserved `xn--` prefix. Path mode supports aliases such as
`xn__a` because the alias stays in the URL path.

Open the panel HTTPS links printed by `pnpm local`. Follow the
[Browser trust](#browser-trust) instructions on first use. A mobile preview publishes the portal and enabled
panels on the private network.

### Choose a profile

Check [product access](../product-admin/placement-and-sessions.md#set-product-access) first.
For development, `pnpm local` starts Watch without demo accounts unless the product
sets a local profile. `pnpm stand up --id sandbox` starts a snapshot without
profile preparation. Both work with empty data and closed registration.
For any review, even of a public screen, use a verified `preview` link.

For a review, run `pnpm stand preview --id review --profile <name>`.
Omitting the name selects `default` for a new ID and the recorded profile on reuse.
Keep the same name, purpose, settings and network mode. A different profile
needs a fresh ID. Recheck the running stand with the original command before
sharing a link. Verify the URL, source, role and intended screen again.

- All standard previews need public registration, even with existing accounts.
  For a closed product, [connect a product profile](#connect-a-product-profile).
  If none exists, report the missing preparation. Keep the restriction.
- `default`, `user`, `organization`, `organization-creation` and `member-api-keys`
  need self-service creation too. For [passkeys-user](#passkey-preview) that
  extra requirement applies only on Wi-Fi. Only default, user and passkeys-user
  support standard phone review. Panel-specific prerequisites still apply.
- To test [initial setup](#initial-organization-installation-proof) with both
  actions closed, use the dedicated fresh E2E command. It tests signup refusal
  and CLI setup. Check self-service creation refusal separately.
- If the checkout's shared package is stale or lacks `dist/index.cjs`, rebuild
  it with `pnpm --filter @amcore/shared build` before retrying. E2E prepares
  its own snapshot. Never change access settings to fix a build.

### Connect a product profile

Use reviewed checkout code. The stand protects against targeting mistakes.
It cannot isolate the machine from malicious product code.

1. In `scripts/stand/product-preview.mjs`, add a unique lower-case name to
   `productProfiles`, a Map. Define only the allowed uses on its entry.
   Set `localProfile` to that name for `pnpm local`. Its `local(m)` runs with
   Watch. Use `preview(m)` for a separate review. Set `snapshotOnly: true`
   for a review without Watch or phone access. Each function receives the
   admitted stand record. Check real sign-in and return `true` only on success.
   Have `preview(m)` print the verified computer links and sign-in instructions.
   Use `printMobile(m)` for the phone links after the checks below.

   Import your preparation functions before registering a name.

   ```js
   productProfiles.set('review-lab', {
     local: prepareLocal,
     preview: prepareReview,
     snapshotOnly: true,
     e2e: 'product-admin-real-stack',
     capture: true,
   })
   ```

2. For phone access, implement `verifyMobile(m)` and `printMobile(m)`.
   Verify the portal and every enabled panel, including operator MFA and
   separate host sessions. Return `true` only after all checks. Print only
   verified instructions. Keep stand startup, ownership and cleanup in AMCore.
   An optional `previewUI: true` sets `AMCORE_PRODUCT_PREVIEW=1` only on the
   preview web server. Never use this display choice to grant access.
3. For an isolated staff test, set `e2e: 'product-admin-real-stack'` on the entry.
   With staff on its own host, use that lane and `--fixture <name>`. Select
   the actual spec in the product Playwright config. In `apps/web/e2e/support/product-setup.ts`,
   define `ProductSetupCommand` as a tuple for `setupCommand(command, input)`.
   In `acceptsProductSetup(m, script, request)`, allow only the required fields
   for `setup-command` or `setup-mail-consume` and the intended fixture.
4. Enforce each request again in `scripts/stand/product-setup.mjs`.
   `productSetupRequest(m, use, request, query)` must check the profile, use
   (local, preview, e2e or mail), exact fields and values. Bind identities
   to actual rows with a fixed, parameterized `query(m, sql, variables)`.
   Require the verified administrator of the initial organization for grants.
   Requests have the form `{ command }`, `{ command, input }` or `{ to }` for mail.
   Return `true` for a permitted built-in operation or recipient. Return
   `undefined` to refuse. For your own operation, return a string array with
   the exact command name first, then fixed options and checked values.
   Await `executeSetupCommand(m, request)` from `scripts/stand/setup-command.mjs`.
   Tests call `setupCommand` in `apps/web/e2e/support/organization-setup.ts` synchronously.
   Both return parsed CLI results. Check the status and IDs.
   Never forward a command, argument list, SQL or endpoint from input.
5. `capture: true` applies to the whole entry. Use separate names for different
   mail needs. It closes both public actions and keeps capture under Watch. Use
   `consumeSetupMail(m, email)` from `scripts/stand/setup-mail-consume.mjs` or
   `consumeSetupMail(email)` in the E2E helper for one authorized recipient.
   For a private link from a verified review with Watch stopped, export
   `mailCommand` in `scripts/stand/product-preview.mjs` with a unique
   `name` and `print(m, email)`. Run `pnpm stand <name> --id <id> --email <address>`.
   Each read returns `{ html, text }` once. The collector accepts addresses like
   `reviewer@e2e.amcore.test` with 1–180 letters (ASCII), digits or `._+-` before
   the fixed domain. Allow only the designated inbox. Reject all others, including
   the owner in any letter case. The domain alone never grants access.
   Check the link's origin and route. Keep its single-use contents out of logs.
6. Test each use independently. Check exact IDs, actions and denials on another
   target. A changed owner or attempt must stop the request without writing to
   the new record. Inspect the active owner before retrying. To roll back, stop
   the stand, keep its data and restore compatible profile code and settings.

### Update or roll back a preview

1. Before switching versions, stop the preview with the version running it.
   Use `pnpm stand down --id <id>` with the printed stand ID, without `--purge`.
   Check that Watch has stopped and all printed addresses are unreachable.
   An older version may not recognize the new flat names or stop every publisher.
2. Keep the worktree and `.amcore`. Repeat the original preview command with
   the same ID, [compatible settings](#reuse-data-after-an-update), profile and placement. Compatible stands
   keep their data and addresses, including older nested names.
3. If you see `Running mobile preview uses different settings`, stop the old
   process with its original version first. If the settings policy changed
   (older local `default` or `user` previews used `variant` instead of `preserve`),
   operator MFA is unavailable, or the version cannot read the record, keep
   the old stand for a compatible version. Choose a new ID for independent
   data and sessions. Never edit the record or disable MFA to reuse it.

## Prerequisites and commands

Install the repository's frozen dependencies. Use its supported Node/pnpm versions
and Docker Compose **5.5.0 or newer** for `pnpm local` and `pnpm stand preview`.
Docker E2E and manual snapshot starts require **2.24.4 or newer**. The ordinary reference
stack retains its separate version floor. For acceptance previews, build the host shared package with
`pnpm --filter @amcore/shared build`. Install Playwright Chromium with
`pnpm --filter web exec playwright install chromium`. Sandbox permissions remain
necessary for Docker, network installs, browser processes and local listening
ports. Keep long runs in a foreground terminal with visible output.

`pnpm test:stands` checks isolation and recovery. Narrow a risk with
`pnpm test:stands --test-name-pattern="startup"`; options reach the Node runner.
Test files run sequentially by default because they share the host network:
Docker network changes can interrupt Chromium's transport checks. Deliberate
concurrent scenarios within a test retain their own process and stand orchestration.

| Goal                                | Command                                    | Data lifetime                                         |
| ----------------------------------- | ------------------------------------------ | ----------------------------------------------------- |
| Start a development snapshot        | `pnpm stand up`                            | Persistent data, no profile preparation               |
| Prepare accounts and prove login    | `pnpm stand preview`                       | Persistent. A ready Wi-Fi preview reuses its links.   |
| Browser mocks and server MSW        | `pnpm stand e2e --lane mocked`             | Per-run source/output, no Docker                      |
| Full product/browser stack          | `pnpm stand e2e --lane real-stack`         | Fresh disposable database                             |
| HTTPS Console host stack            | `pnpm stand e2e --lane console-real-stack` | Fresh disposable host-mode database                   |
| Inspect selected preview            | `pnpm stand status`                        | Read-only                                             |
| Current operator sign-in code       | `pnpm stand code --id <stand-id>`          | Read-only; prints one code, never the secret          |
| List records and labelled resources | `pnpm stand list`                          | Read-only, includes missing-source orphans            |
| Stop preview                        | `pnpm stand down`                          | Retains named volumes                                 |
| Recover interrupted run             | `pnpm stand recover --id <stand-id>`       | Keeps data. Can restart a Wi-Fi preview.              |
| Delete preview data explicitly      | `pnpm stand down --id <stand-id> --purge`  | Deletes the selected stand's volumes and built images |

`--id <stand-id>` selects a recorded identity, never an arbitrary URL or Compose
project. Default preview ID is `preview` within this checkout; e2e uses a fresh ID.
After checking the scenario, `pnpm stand preview` starts Watch unless the product
requires a snapshot. Use `pnpm stand status --id <stand-id>` to check Watch.
For an ordinary foreground preview, press Ctrl+C to stop Watch. Use
`pnpm stand down --id <stand-id>` to stop the containers. For a Wi-Fi preview,
use the [managed Wi-Fi commands](#review-a-preview-from-a-phone-on-the-same-wi-fi).
Restart the same ID and profile after changing dependencies. Watch applies
ordinary source edits while the preview runs.

E2E refuses preview-purpose IDs so tests cannot change acceptance data.
`list` is diagnostic: resources removed concurrently after enumeration are skipped;
Docker connection or permission failures are still reported. Listing grants no
ownership or cleanup permission.
Scoped tests use `pnpm stand e2e --lane real-stack -- credential-containment.spec.ts`.
Low-level Playwright configs require an active supervisor lease; overriding
baseURL/project/environment does not authorize an external target.

### Diagnose a slow or unavailable stand

1. From the checkout that started the preview, find its ID with `pnpm stand list`.
2. Run `pnpm stand status --id mobile-review --diagnostics` with that ID.
   This read-only snapshot sends one login request to the selected HTTPS preview.
   It can warm the route. HTTP-only previews report `not-applicable`.
3. Check `errors` first. Exit 1 means invalid arguments, missing or invalid records
   or incomplete inspection. Check the ID, Docker context and permissions.
   Keep available observations. Exit 0 means the check completed, even for a failed site.

Match the selected ID to a `verified: true` container. Other checkouts on the
local engine appear by UUID and attempt. Never act on a matching name alone.
`lastStage` and `recordedMobileReady` describe the saved launch. The flag
can remain true after shutdown. Watch tracks files. Check current container
state and HTTPS separately. Rows can reflect slightly different times.

| Observation                                                       | Next action                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Starting or still waiting for preview                             | Check the terminal or `.amcore/stands/<id>/mobile-preview.log`. A running but unhealthy API can block web startup. Run the command in `checkCompilation` for recent web logs. Look for a fresh compilation message and its completion. Keep logs private. |
| HTTPS 200 with `lateResponse`                                     | Headers arrived after the normal eight-second mobile check. Allow the page to load. Compare memory and restart counts before repeating.                                                                                                                   |
| `portal.name` is `timeout`                                        | Name lookup exceeded three seconds. Even with `portal.https` 200 at the expected address, check name resolution on the device before restarting.                                                                                                          |
| `portal.https` is `timeout`                                       | No headers within the extended 15 seconds. Check container state and logs. A timeout alone cannot identify the cause.                                                                                                                                     |
| Name mismatch, missing interface, refused connection or TLS error | Check name resolution, Wi-Fi address, listener and certificate respectively. The request uses the expected address independently of name resolution.                                                                                                      |
| HTTP 502                                                          | The gateway answered. Check web even when Watch is running.                                                                                                                                                                                               |
| web exited                                                        | Save exit code, restart count and OOM flag before restarting. Only `confirmedOomExit: true` confirms a Docker out-of-memory termination, even with exit code 0. Code 137 alone is inconclusive. A restart can clear the flag.                             |

A missing Docker network ID can mean a container was created but never started.
Confirm the startup failure and the selected stand's ownership first.
For this partial start or a stopped web with a live Wi-Fi owner, stop only your own preview with
`pnpm stand down --id mobile-review`, then repeat its original preview command.
For a changed address or interrupted owner follow [Wi-Fi recovery](#review-a-preview-from-a-phone-on-the-same-wi-fi).
Verify HTTPS 200, running web and the actual page. Leave other stands alone.

`memory` shows Docker stats usage / limit. A null counter is unknown.
Desktop and OrbStack run containers inside a VM. Never add VM and container
figures. Docker stats omits swap. A snapshot cannot identify the cause of memory pressure.

**Optional manual swap check.** This starts a short process inside your own
running container. Skip it unless the selected row is verified and you trust
its image. Keep the same local Docker context. Set `cid` to that row's full
`container` ID. Check each step before continuing.

1. `docker info --format '{{.CgroupVersion}}'` must print `2`.
2. `docker inspect --format '{{.HostConfig.CgroupnsMode}} {{.State.Running}} {{.State.StartedAt}}' "$cid"`
   must show `private true`. Save the start time.
3. `docker exec "$cid" /bin/cat /proc/self/cgroup /sys/fs/cgroup/memory.swap.current`
   should print `0::/` and a byte count. For example, 1048576 means 1 MiB.
4. Repeat step 2 and the snapshot. Discard the result if the ID, ownership,
   state or start time changed. Missing files, permissions or unexpected
   output mean unknown. Do not elevate privileges or inspect a neighbour.

### Initial organization installation proof

Use a fresh closed-registration fixture for the first account and organization:

```sh
pnpm stand e2e --lane real-stack --fixture organization-setup -- organization-initial-setup.spec.ts
```

This fixture disables public signup and self-service organization creation.
It runs the compiled setup command in the owned API runtime image.
The existing password-recovery flow generates and consumes the actual rendered email link.
A test-only replacement for the mock transport sends fake-recipient mail to an internal collector container.
The collector has no published port or volume. It retains at most1MiB in memory for five minutes.
The admitted helper consumes each message once through the pinned owned container.
Tokens never enter test attachments, trace, screenshots, logs or command arguments.
This fixture uses only the list reporter with API-step printing disabled.
HTML/blob reports retain navigation URLs even without traces, so they are not enabled here.
The production email provider and environment contract contain no capture feature.
Each run owns its database, images and cleanup. It cannot reuse an owner preview.

### Practice team access

Managed stands keep [closed product actions](../product-admin/placement-and-sessions.md#set-product-access) closed.
Profiles can further limit access. If a required profile needs open signup, preserve the failure.
Run its open contract separately and test the product's actual refusal. Follow the
[replacement procedure](updating-a-fork.md#check-for-losses-during-an-update) for incompatible scenarios.

**Separate panel hostname?** Skip this check. Keep the chosen host and
[verify the separate sessions](../product-admin/placement-and-sessions.md#session-and-account-behavior)
and invitations on an authorized installation with that placement. Changing to
a shared site would change sign-out behavior.

Use a disposable product checkout with the ready panel on the site, open signup
and self-service organization creation off. Keep the saved languages, panel alias
and Console settings. Compare them with the agreed handoff before running anything.

1. With permission, prepare a private, ignored `.env` with fake values only.
   Set `AUTH_PUBLIC_SIGNUP_ENABLED=true` and `ORG_SELF_SERVICE_CREATION_ENABLED=false`
   explicitly. Check both against the owner's choices. Record the file checksum.
2. Run `docker compose --env-file .env -f docker-compose.yml config --format json`
   with no shell overrides. Parse the output in memory. Compare just those two
   fields in both `services.api.environment` and `services.worker.environment`.
   Never print the full configuration or copy it into the stand. Stop on missing,
   changed or conflicting values. Confirm permission for the local test.
3. Recheck the file checksum and run exactly:

   ```sh
   pnpm stand e2e --lane real-stack --fixture organization-access -- organization-access.spec.ts
   ```

4. Match the checkout revision, changes, file checksum, policy pair, run ID and
   team ID to this trial. Check the checksum again. The stand builds its own
   environment and checks both running services before assignment. A passing run
   cannot validate a different input file or replace missing approval.

The test uses the same internal mail collector and cleanup as initial setup.
It verifies recovery, first administrator sign-in, one invitation, explicit
acceptance, limited member access and independent registration without team access.
It sends no external mail and retains no accounts for a preview.

The fixed-shop example uses `--fixture organization-shop` on a fresh Docker E2E
instead: buyer signup stays enabled and self-service organization creation is disabled.
It has no mail collector or initial-account mutation helper access.

### Organization creation and first-administrator invitation

Use a separate closed-registration fixture for operator provisioning:

```sh
pnpm stand e2e --lane console-real-stack --fixture organization-provisioning -- organization-provisioning.spec.ts
```

This fresh fixture selects Resend with fake credentials. Its sanitized source copy
routes direct mail to the same internal collector; SDK fallback URLs also remain
internal. It does not contact Resend or prove external inbox delivery. The fixture
keeps the managed development environment; it does not bypass production startup
requirements or prove production TLS configuration.

The test prepares only its first operator account through the guarded setup helper.
It uses an actual recovery email before granting that disposable account platform
access. Organization creation then uses Console. The recipient receives the actual
rendered invitation and verification emails, registers through the invitation and
explicitly accepts. Registration and verification must leave membership empty.
The helper cannot bootstrap an organization or administer the recipient account.

The collector, ownership checks and secret-artifact restrictions above also apply
to this fixture. It cannot reuse a preview or send mail to ordinary addresses.

### Support-mail recipient completion

Use fresh, separate website/staff/Console fixtures:

```sh
pnpm stand e2e --lane product-admin-real-stack --fixture support-mail-path -- console-support-mail.spec.ts
pnpm stand e2e --lane product-admin-real-stack --fixture support-mail-host -- console-support-mail.spec.ts
```

Both fixtures use fake Resend credentials and redirect every supported provider
entry path inside the source snapshot to the internal collector. The direct
replacement preserves the final synchronous transport callback. These runs
prove rendered links and recipient completion, not external inbox delivery.
They retain only step-free list results, with trace/video/screenshots disabled.

For manual inspection use a separate mock preview:
`pnpm stand preview --id support-mail-review --profile support-mail`.
It prepares fake targets and labelled historical examples, preserves later owner
actions on refresh, and sends no real email. It has no collector. Do not use
preview examples as retention, elapsed-time or recipient-completion proof.

Test the same lifecycle through the HTTPS Console with:

```sh
pnpm stand e2e --lane console-real-stack --fixture organization-setup -- console-organization-setup.spec.ts
```

For manual initial-setup acceptance, prepare a separate fresh preview:

```sh
pnpm stand preview --id initial-organization --profile organization-establishment
```

This preview keeps demo registration available and disables self-service organization creation.
It prepares the usual two demo accounts and marks only the recorded demo USER mailbox as confirmed.
The isolated test above verifies the link through its internal collector. Neither run proves delivery to an external inbox.
In Console, open **Organizations → First organization**, enter `demo.user@preview.amcore.test`, and select **Continue**.
The next step explains that this demo account has already confirmed its email. Enter the organization details,
continue to confirmation, then select **Create organization**. The operator receives no organization membership automatically.
Refreshing this preview preserves the completed setup and does not restore removed access.
Use the ordinary default preview on a separate ID to inspect self-service creation.

For self-service creation acceptance, use
`pnpm stand preview --id organization-creation --profile organization-creation`.
This opens and cancels the new form without creating an organization for the reviewer.

The web package's `test:e2e` and `test:e2e:real-stack` commands delegate to
these managed lanes.

A stand starts the web service closed to search engines. To try the open state, set
`AMCORE_STAND_WEB_SITE_ORIGIN` (an `https` origin, for example `https://shop.example.test`; the stand
adds it to the trusted origins) and `AMCORE_STAND_WEB_SEO_INDEXING=enabled` in the shell that runs
`pnpm stand up`, then request the stand with `-H 'Host: shop.example.test'`. A running stand refuses a
changed environment, so run `pnpm stand down` before the next `up` with other values. See
[Search-engine indexing](../frontend/seo.md#try-the-open-state-locally).

`test:e2e:console-real-stack` delegates to the HTTPS host lane;
`pnpm test:console-session-e2e` remains its entry point.

### CI lane reproduction

`node scripts/e2e-ci.mjs --all` runs the complete Web E2E contract locally with
CI settings through the same entrypoint as each GitHub lane. Local execution is
sequential; GitHub lanes have independent runners and fresh stands. See
[frontend testing](../frontend/testing.md#complete-ci-e2e-locally) for group
selection and inventory proof. These commands never reuse owner preview data.

### Migration image in Docker stands

The Docker stand's `migrate` service uses the separate
[migration image](migrator-image.md). Keep its Tini entrypoint and default CLI
command. The image adds its disconnect-check startup option only to the selected
migration URL. It preserves `E2E_DATABASE_URL` priority and does not change the
stand's API/worker URLs or database role defaults. Host-side API Testcontainers
continue to use their own Prisma CLI configuration; they do not use this image.

### API Testcontainers

Backend Jest + SWC E2E uses `pnpm --filter api test:e2e`; scope it with
`--runTestsByPath test/<name>.e2e-spec.ts`. This is a separate lane from managed
browser stands. Its shared helper starts fresh Postgres/Redis Testcontainers,
sets their application/migration URLs and supplies a suite-local random JWT
secret before application import. No local `.env` preparation is required.
Secondary apps in the suite share that test secret. The shared setup helper
attempts cleanup of its created application and containers if bootstrap fails.
Tests using a custom setup remain responsible for its teardown.

Prepare a fresh checkout with `pnpm install --frozen-lockfile`, then
`node scripts/api-e2e-ci.mjs --prepare`. Preparation generates Prisma and builds
shared; execution checks the preparation receipt before discovery or Docker.
`node scripts/api-e2e-ci.mjs --all` runs the standard inventory sequentially.
SWC transforms E2E TypeScript to ESM and preserves decorator metadata.
Run API `typecheck` separately. The preparation receipt hashes the shared SWC
config, so a compiler-setting change requires a new `--prepare`.

`--shard=i/n` uses Jest's built-in partition, with at most three shards.
Each suite gets one fresh in-band Node process and a 1 GiB V8 heap limit.
No pool replays or automatic suite retries are allowed. Missing assertion metadata,
skipping, signals, forced exits and incomplete reports fail the run.

When a suite fails, read the first cause in the final summary. A later
process or cleanup error can appear alongside it. The summary identifies
the first failed test by a simple static title or its position in the suite.
Open the indicated `report.json` locally for details. Default paths start
at the repository root. With `API_E2E_OUTPUT`, look under that directory.
Keep raw errors private because they can contain input values. If the
report write failed, the file may be stale or missing.

The parent saves partial evidence under `.amcore/api-e2e-results`.
Natural process exit and absence of attempt-labelled containers are required.
Shared teardown attempts workers, app and containers even after a close rejection.
Cleanup has phase deadlines and a 60-second parent deadline. Forced termination
cannot turn a failed attempt green. Malformed reporter data cannot disable the
termination watchdog. Custom queue-graph teardown also retains close failures and
attempts its Redis stop. Only a complete ordinary assertion-failure report permits
the next suite; incomplete reports stop the lane. Emergency container removal checks both exact
run and attempt labels. It never removes Ryuk or another run's resources.
CI artifact admission binds the canonical plan to the current GitHub run and attempt.
For local artifact inspection, the aggregate command requires explicit `--local`
and rejects inherited GitHub run context. Local inspection still checks checkout
SHA and full evidence; it does not admit stale evidence in CI.
A new local full run needs a changed hypothesis or its designated delivery stage.

#### Resolve API E2E preparation errors

From `apps/api`, return to the repository root with `cd ../..`. Use the first
reported cause before retrying.

- Missing API dependencies or a missing or mismatched installed lock file:
  run `pnpm install --frozen-lockfile` for missing dependencies. Then check with
  `node scripts/api-e2e-ci.mjs --check-install`. If a frozen install left a mismatch,
  [review the lockfile](fork-update-checks.md) before another install.
- Missing or changed generated files, changed preparation inputs (including
  schema changes), or a missing, invalid or incomplete preparation receipt:
  run only `node scripts/api-e2e-ci.mjs --prepare`. Keep the receipt intact.
- For a version, source file or permission error, resolve that error first.

Run `node scripts/api-e2e-ci.mjs --plan=1` to verify preparation and discovery.
A successful plan does not run the tests. Repeat the original test command.

### Managed stand admission

A managed invocation performs full admission before work, holds its lease and
pins the local Unix Docker endpoint and full DB/Redis container IDs. SQL fixtures
then authenticate the active run and use that exact Postgres container, without
re-rendering Compose or inspecting the whole stand for each query. The local psql
connection has explicit socket/user/database/port and cleared connection defaults.
It verifies the stand marker under a shared row lock in the same transaction as
the fixture work; missing or changed markers refuse before fixture SQL. Wrapper
bookkeeping preserves normal SELECT output and UPDATE command tags. Caller
transaction control and reconnects are unsupported. Redis likewise uses its exact
admitted container and explicit local transport. No target fallback or automatic
adoption occurs; recreation requires a new admission. Preview SQL uses the same
invocation-scoped lease/target capability. Bootstrap is a separate bounded step.

Managed stands apply migrations through the production migrator. Their separate
`seed` service runs the existing guarded catalogue seed from the API `build` target,
as user `node`, against the same admitted local database. Its image participates
in the stand's build-intent, identity and cleanup inventory. The service has no
published ports or source mounts. It is absent from production Compose.

## Open an HTTPS preview on the Mac

Managed HTTPS previews on macOS use the same local preview CA across projects.
The preview command first checks that the server is reachable and presents
a certificate for the exact name signed by the expected CA. It then checks
macOS trust before sign-in. A network or certificate mismatch stops the
command before any trust change. On first use,
rerun the HTTPS preview with `--install-preview-ca` after the reviewer approves
the trust change. The reviewer confirms any macOS prompt in their own account.
Use ordinary Chrome to verify the portal and the selected administration
surfaces. The CA key stays in the user's Application Support directory. Caddy
receives only the certificates and keys for that stand.

## Review a preview from a phone on the same Wi-Fi

On macOS, use OpenSSL and a private Wi-Fi network for phone reviews. Start
one HTTPS stand for all enabled screens on both devices. Replace the example IPv4
address with the address assigned to the Mac's private Wi-Fi interface.

```sh
pnpm stand preview --id mobile-review --mobile-ip 192.168.1.59
```

This command preserves the product's locales and panel placement. Use the same
worktree and ID for the same application. Repeating the command on a healthy stand
returns the existing URL. For dependency or version changes, follow
[Update or roll back a preview](#update-or-roll-back-a-preview). Keep local and network IDs separate. If the placement
or preview type changes, [preserve the old data](#reuse-data-after-an-update) and start a fresh ID. A new
stand has independent data and sessions.

Use a trusted network. Anyone who knows the demo password can change data
in the demo organization. Operator access still requires MFA. The command
checks the configured forms and protected pages before sharing the stand.

The managed process runs outside the launching terminal. Wait for the
printed addresses. Choose **Portal**, **Product administration** or
**Operations Console** as appropriate. Check the exact screen on the Mac
and use its full address for the phone QR. The printed Console link opens Users. The listener
serves the enabled web addresses. Only the portal forwards public file reads without credentials.
A timeout or Ctrl-C can end the wait while the preview continues to start.
Check `pnpm resources`, `pnpm stand status --id mobile-review --diagnostics`
and `.amcore/stands/mobile-review/mobile-preview.log`. Once ready, repeat the
same preview command to retrieve the links. To stop the running preview,
use `pnpm stand down --id mobile-review`.

On a Mac that has never used this CA, add `--install-preview-ca` with the
reviewer's approval. The command checks current trust first. If macOS requests
confirmation, the reviewer confirms the SSL trust change in their login keychain.
Later runs reuse that trust.

The Mac retains the same preview certificate authority (CA) in the user's
Application Support directory across worktrees and forks. For a new device,
provide the printed **Android CA** file or **iPhone CA profile**, along with
the SHA-256 fingerprint. Keep the CA private key on the Mac. If the device
already trusts this CA, open the link directly. The paths printed by the command are
local to the Mac. Attach only the matching public file through a transfer
channel the owner can open on the phone. For Android, you can also copy it
over USB to Downloads. For iPhone, have the owner open a download link in Safari. If another app
only saves the file to Files and no profile appears in Settings, reopen the
download link in Safari. Send the fingerprint
and source Mac in the same handoff. Keep the private key and the stand
directory on the Mac.

- On Android, import the public CA file through the device's certificate
  installation settings. Select **CA certificate** and confirm the prompt.
- On iPhone, open the profile in Safari. Install it under **Settings → General
  → VPN & Device Management**. Then enable full trust under **Settings →
  General → About → Certificate Trust Settings**.

Confirm that the exact screen URL opens without a certificate warning and
that sign-in works on the phone.

Use the printed **Product administration** address for the demo organization
and **Operations Console** for Users. A panel can have its own hostname or
a localized path on the portal. Disabled Console has no link. The direct API
and Docker services remain local. Verify each hostname on the viewing device.
If a name fails, check local name resolution and Wi-Fi client isolation.
Keep the hostname in the URL so the browser can verify its certificate.

The Mac runs the network preview. Windows, another Mac, Android and iPhone
can be viewing devices. Use the latest **Preview CA SHA-256** in the printed
log file. On a second Mac, check the public **Android CA** file before importing
it. Replace the filename with the received path.

```sh
openssl x509 -in amcore-preview-ca.cer -inform DER -noout -fingerprint -sha256
```

Stop on any mismatch. With the viewer's approval, use Keychain Access to
[add the certificate](https://support.apple.com/guide/keychain-access/add-certificates-to-a-keychain-kyca2431/mac)
to the viewer's login keychain. Double-click the certificate, expand
[Trust](https://support.apple.com/guide/keychain-access/change-the-trust-settings-of-a-certificate-kyca11871/mac)
and allow SSL trust. Close the window and confirm the prompt.
Reopen the exact link without bypassing warnings. For Windows, follow the
[Chrome steps below](#open-an-https-preview-in-windows-chrome). Remove preview trust on a dedicated
test device after use. Other stands on the same Mac may share this root.

Use `pnpm stand status --id mobile-review` to check the published name,
HTTPS response, web container and Compose Watch. A 502 response reaches the
HTTPS listener but the gateway could not reach the portal.

If the Mac's private address changes while preview is running, repeat
`stand preview` with the same ID and the new `--mobile-ip`. The old URL
and data stay the same. Wait for the command to report readiness again.

### Diagnose a mobile launch failure

Replace `mobile-review` with the ID from the failed command. Stay in that checkout.

1. Read the first error and the latest attempt in
   `.amcore/stands/mobile-review/mobile-preview.log`. Keep the log private.
   A launch can fail before it creates `manifest.json`. With only a log, fix
   the cause before starting again. There is no stand record to inspect.
2. With a record, run `pnpm stand status --id mobile-review --diagnostics`.
   Check [the build queue](local-resources.md#recover-after-an-interruption)
   separately. A released lock says nothing about Docker image publication.
3. Check the stand lock in `.amcore/stands/mobile-review/lease`. If it is gone,
   skip recovery. After resolving the issue, repeat the preview with the same
   ID and current IP. To stop the containers instead, use `down` below.
4. On macOS, read only `pid`, `birth` and `worktree` from the lock's `owner.json`.
   Keep the token private. Check the checkout and compare `birth` with
   `LC_ALL=C ps -p <pid> -o lstart=` on this Mac. A failed process check
   alone does not prove exit. The managed command checks again.
   If the owner is alive, wait or use the normal stop command. If the owner,
   record or attempt changed, start diagnosis again. Leave an incomplete
   lock or an uncertain owner untouched. Never remove the lock yourself.
5. Only if the same owner exited and left its lock, run
   `pnpm stand recover --id mobile-review`. If the IP changed, use this form
   with the Mac's current private address instead.

```sh
pnpm stand recover --id mobile-review --mobile-ip 192.168.1.60
```

Once the Wi-Fi supervisor exits, you can run `recover` even if Watch or
name publishers remain. Recovery refuses a live supervisor and verifies
ownership before stopping remaining processes.
If ownership is unclear, stop and inspect the stand. Never remove the lock by hand.

Recovery keeps the data and restarts a compatible preview on the same URLs.
If the profile or settings no longer work, or an older stand lacks operator MFA
for an enabled Console, recovery stops the stand without reopening Wi-Fi. This needs no `--mobile-ip`,
even if the old IP is gone.
Check `pnpm stand status --id mobile-review` for a stopped stand and Watch.
Keep the record and [use a new ID](#update-or-roll-back-a-preview) for the next preview.
Do not add `--purge` to recovery when you need the data. It deletes the volumes.

Use `pnpm stand down --id mobile-review` to close Wi-Fi access and stop Watch
and the containers. This keeps the data for the next run.

If an installed icon fails after readiness, open its saved URL directly in
Chrome or Safari. Check Wi-Fi, name resolution and the exact address before
changing certificate trust. If the browser works but the icon fails, capture
the address and error so the agent can diagnose the installed app.

### Open a signed-in preview on this computer

Use this for trusted demo data on the computer running a managed preview.
Keep Watch running. Wait for verification, including all enabled panels on
Wi-Fi. Use the ordinary URL to test sign-in itself, for a public page, or
for product profiles, mocks and the account MFA simulation.

On desktop, automatic sign-in requires a dedicated local port. An older
stand created without it keeps its data and manual sign-in across restarts.
To use the link on a supported setup, create a **new ID** with independent
demo data. Keep the old ID for reviews that need its existing data.
Desktop HTTPS supports automatic sign-in only on macOS. On other systems
keep HTTPS and sign in manually. A new ID cannot change that restriction.
Desktop HTTP can use a local link. A managed Wi-Fi preview uses its existing
HTTPS address and only accepts automatic sign-in from the stand computer.

1. Check the target in a clean browser context with the intended demo role.
   Close that context. In another terminal in the same checkout, issue **one**
   link for the requested screen. IDs belong to their checkout.
   For example, on a Russian-enabled stand
   named `review` with a prepared demo operator, run

   ```bash
   pnpm stand link --id review --area console --path '/users?sortBy=lastLoginAt&sortOrder=desc' --locale ru
   ```

   Choose the area and a protected page relative to it. Omit the locale
   and panel alias from the path. The stand resolves the host and prefix.

   | Area                | Example path         | Required account                              |
   | ------------------- | -------------------- | --------------------------------------------- |
   | `product` (default) | `/settings/sessions` | Demo user                                     |
   | `staff`             | `/organizations`     | Demo user with organization ADMIN access      |
   | `console`           | `/users`             | Enabled Console with demo SUPER_ADMIN and MFA |

   The locale defaults to the stand's base locale. Use existing protected
   pages with plain path segments (ASCII letters, digits, underscores or
   hyphens). Use the page's actual filters. Omit secrets and redirects.
   New pages in these protected route groups need no separate link registry.

2. Send the complete link and printed expiry privately to the owner.
   Do not open their copy, record it in logs or put it in a QR.
   For [phone handoff](#handoff-a-preview-with-a-phone-qr), use the ordinary
   screen URL and manual login even on the same Wi-Fi.
3. The owner opens the link in a normal tab on the stand computer.
   The first local redemption spends it, even on a session conflict.
   Each new link replaces the previous one for that stand. An unused link
   lasts up to 24 hours within the same Watch run and stand generation.
   For overnight review, leave the stand running and its address unchanged.
4. Check the signed-in account after an interruption. If another account
   is active, save any drafts and sign out before requesting a fresh link. Tabs on the same
   site share a session. Use separate stands for simultaneous roles.
   Ordinary Watch edits keep the session. After logout or session expiry,
   sign in normally or request a new link. If issuance fails, check Watch,
   the selected page, profile and role before trying again. After an address
   change, verify the restarted preview and issue a new link. When finished,
   stop foreground Watch with Ctrl+C if applicable. Run `pnpm stand down --id review`
   and verify with `pnpm stand status --id review`.

The temporary page uses normal sign-in. Its scripts can see the demo
password and, for operator sign-in, a current MFA code. Trust the browser,
extensions and preview code. The code could also authorize another operation
while valid, including on another device with the other required proofs.
Never extract or share the automatic sign-in code, browser data or network
captures. For an authorized manual operator sign-in, supply a fresh code
separately when the form asks. A request for debugging data is insufficient.
The operator gets full SUPER_ADMIN rights. Recent MFA can
already satisfy a role change for up to ten minutes. Later **prompts** still require manual
confirmation. Use the [manual operator flow](#operator-sign-in-on-a-preview)
when checking these prompts.

### Handoff a preview with a phone QR

When the process calls for an owner preview or the owner requests one, check
the computer and phone links for the agreed screen after the stand reports
readiness. For each screen, both links use the same stand. Send both links and open the QR without a separate request.
Use the same phone URL
for the link and the QR, including the locale, path, query and fragment.
Prepare and verify the portal and each enabled panel link and QR. Open the
requested screen's QR again after changes without restarting a healthy stand.
Keep the demo credentials beside it. Encode only the checked URL. For an
[operator](#operator-sign-in-on-a-preview), provide the current code separately
when requested by the form. On Wi-Fi a fresh browser opening a protected
Console section can receive the normal login page instead of a 404. If sign-in
returns home, scan the same QR again. If a signed-in user lacks access, the
screen remains unavailable.
A path shares the portal session. Use a separate browser or sign out before
switching roles. A second tab shares that session. Separate panel hosts have
independent sessions. Stopping the listener does not revoke sessions.

Generate the QR locally with `qrcode` from the web package. Use an installed
checkout of the same product. If needed, install the checkout's workspace
dependencies first. On the Mac, use a temporary directory for the SVG.

```bash
qr_dir=$(mktemp -d)
phone_url='https://preview.example.local:4443/ru/example?tab=recent#summary'
pnpm --filter web exec qrcode -t svg -o "$qr_dir/preview.svg" -- "$phone_url"
```

Replace the example URL with the checked phone URL. Put only that URL in
the QR. For sign-in, keep the test account next to the code in the local
SVG. This macOS example uses Python 3 to escape XML characters and leaves
the QR margin intact. Replace the two placeholders with the stand's test
credentials, or leave both empty for a public page.

```bash
preview_user='demo@example.test'
preview_password='<test password>'
python3 - "$qr_dir/preview.svg" "$preview_user" "$preview_password" <<'PY'
import sys
import xml.etree.ElementTree as xml

path, login, password = sys.argv[1:]
xml.register_namespace('', 'http://www.w3.org/2000/svg')
qr = xml.parse(path).getroot()
qr.attrib.update(x='10', y='48', width='300', height='300')
width = max(680, 350 + 13 * max(len(login), len(password)))
page = xml.Element('svg', width=str(width), height='360')
xml.SubElement(page, 'rect', width='100%', height='100%', fill='white')
page.append(qr)
for x, y, label in [(24, 34, 'Scan with your phone to open the preview scenario'),
                    (320, 168, login), (320, 204, password)]:
    text = xml.SubElement(page, 'text', x=str(x), y=str(y), fill='black')
    text.set('font-family', 'monospace')
    text.set('font-size', '18')
    text.text = label
xml.ElementTree(page).write(path, encoding='utf-8', xml_declaration=True)
PY
xmllint --noout "$qr_dir/preview.svg"
```

Open the SVG in the owner's computer browser, for example with
`open -a Safari "$qr_dir/preview.svg"`. Check that the QR and any sign-in labels
are visible before handing off the preview. For a screen that requires sign-in,
verify that the displayed account reaches the agreed screen from a fresh phone
session. If you cannot complete the phone check, ask the owner to confirm it.
If the browser cannot open, report
the issue with the checked links. Keep the SVG local and remove the temporary
directory when the preview ends.

### Open an HTTPS preview in Windows Chrome

**Unverified on a real Windows computer.** Use this procedure with an agent for
an HTTPS preview that Windows can already reach. The Wi-Fi launch command above
runs on macOS.

1. Ask the agent for the exact HTTPS URL, its public root certificate as a DER
   `.cer` file, and the expected SHA-256 fingerprint. For a managed macOS preview,
   use the **Android CA** file. For a local Caddy preview, use that stand's root.
2. In Windows PowerShell under the account that runs Chrome, check the saved
   file. Replace the example path with your file path.

   ```powershell
   $previewRoot = 'C:\Users\me\Downloads\amcore-preview-ca.cer'
   Get-FileHash -Algorithm SHA256 -LiteralPath $previewRoot
   ```

3. Compare the hash with the agent's fingerprint, ignoring case and colons.
   Check **Trusted Root Certification Authorities → Certificates** in
   `certmgr.msc`. If the verified root is missing, import it into the current
   user's store. Confirm the Windows prompt if one appears.

   ```powershell
   Import-Certificate -FilePath $previewRoot -CertStoreLocation 'Cert:\CurrentUser\Root'
   ```

4. Open the exact URL in ordinary Chrome. Confirm that it opens without an
   HTTPS warning, then sign in. If it fails, have the agent check name resolution,
   the certificate name and the Windows account.

To remove trust, delete only the verified preview root in `certmgr.msc`. This
also removes trust for other previews signed by that root.
[Microsoft Import-Certificate reference](https://learn.microsoft.com/en-us/powershell/module/pki/import-certificate)

## What an agent gives the reviewer

For [product profiles](#choose-a-profile), use the verified product credentials.
Standard preview uses `demo.user@preview.amcore.test` (USER) and
`demo.super-admin@preview.amcore.test` (SUPER_ADMIN when enabled), with the public
demo password `Demo!AMCore2026`. Recreating the stand preserves these credentials.
Preview login checks use the checkout's base-locale catalogue for the login form
and accept the account's saved supported locale on the product home page.
Tests that need unique users or password changes create separate test accounts;
technical DB/JWT secrets remain random. Production never seeds these accounts.

After `preview`, provide the printed localized URL, login/password for each role,
source hash and the concrete scenario to inspect. Accounts are registered through
the real API, roles are assigned only to those accounts, and browser login/access
is verified. Keep the stand running until acceptance or explicitly scoped cleanup.
The [custom administration example](../product-admin/adoption.md#connect-the-chosen-interface)
can prepare a copy-only adapter for the existing `organization` profile.
Run its `--preview` generator only when `locales.json` serves one locale and `admin-console.json` has `"mode": "disabled"`.
The adapter records provenance before writing and preserves later owner changes.
It does not introduce a global preview profile.

The default preview and `--profile user` prepare USER and, when enabled, the Console operator. Like `--profile organization`, they create
an organization owned by USER with its organization ADMIN membership.
`--profile organization-roles` instead seeds a large reproducible dataset for the role editor: three
organizations, 55 custom roles (presets, advanced and DENY rules, shared and duplicate rules, one role
too large to edit), 220 fake members without passwords, and 14 invitations. USER administers all
three and holds one custom role. A few Acme members show the member access view: a veto on one field, a
blocked delete, a holder of more roles than the per-role breakdown covers and a link to a role of another
organization. Rows are written only through marker-locked fixture SQL and are
skipped when already present; a repeat run verifies the recorded identity and never undoes edits.
The command prints one roles page address per organization.
`--profile member-api-keys` creates an organization with four sample members:
No integrations, Export manager (3 keys), Automation manager (25 keys) and Large
integration set (1001 keys). Sample keys have no usable secret. This fixture uses
managed marker-admitted SQL and never resets completed owner actions. Open the
printed Members address to inspect empty, expiry, pagination, revoke and limit.

The default also prepares SUPER_ADMIN when the Console feature is enabled.
For notification delivery acceptance, create a fresh ID with
`pnpm stand preview --id notification-work --profile notification-work`.
This profile adds an internal fake Telegram provider and 17 repeatable delivery
cases. It sends no real messages. Five actual client HTTP429 witnesses establish
one safe retry case; its sixth call can receive fake acceptance. Claims initially
start paused. Other cases cover pending cancellation, a reserved/spent grant,
unknown effects, permanent failure, changed version/target, protected legacy
history, old/recent cleanup and truncated/expired history. Repeated preview keeps
the owner's changes and does not reseed removed deliveries. The fake provider
counter uses an owned volume; stop/purge follows the usual managed commands.
For AI run control acceptance, use `pnpm stand preview --id ai-run-control
--profile ai-run-control`. This profile pauses new AI claims and creates five text
runs through the owner API: queued, transient retryable, permanent failure,
recent cancellation and cancellation older than 30 days. It uses the mock model.
Repeated preview keeps the owner's changes.
For the Console Scheduled jobs screen, use `pnpm stand preview --id scheduled-jobs
--profile scheduled-jobs`. The running worker records its frequent jobs itself; the profile
adds a result history to the daily jobs, which otherwise show "No runs yet" until 02:00:
cleanup partly done and overdue, notification cleanup failed and overdue, invitation cleanup
with no recorded end. GeoIP is turned off in a stand. Repeated preview keeps the owner's changes.

For isolated Overview source-failure and chart-navigation checks, run
`pnpm stand e2e --lane real-stack --fixture console-summary -- admin-overview.spec.ts -g 'summary fixture'`.
The fixture requires an enabled Console. Its source copy uses path mode for the
Console and product admin and keeps the configured locales and aliases.
This E2E-only fixture retains real authorization, stores a prepared failed delivery,
and provides controlled source responses through an internal proxy. Its local,
pinned Grafana has an offline dashboard with no metrics. The test proves navigation
and time selection, not monitoring history or real provider delivery. It uses a
fresh stand and cannot reuse an owner preview; managed cleanup owns all resources.

For the Console Integrations screen, use `pnpm stand preview --id integrations --profile integrations`.
The profile marks the demo `SUPER_ADMIN` address verified (a demo-only mailbox substitute), because
the test email goes only to the operator's own verified address. A stand uses the mock email
provider, so the test shows **Simulated** and no mail leaves the machine. Repeated preview keeps
the owner's changes.
For Console user sign-in diagnostics, run:

```sh
pnpm stand preview --id login-diagnostics --profile login-diagnostics
```

Use a checkout with the Console enabled; this profile refuses a disabled Console.
Sign in with the standard demo SUPER_ADMIN above. In **Users**, clear the
search and search one full email below, then open its name:

| Search email                      | Initial sample                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------- |
| `login-local@preview.amcore.test` | Password configured, no linked accounts                                                |
| `login-oauth@preview.amcore.test` | No password, Google linked                                                             |
| `login-mixed@preview.amcore.test` | Password and Google, GitHub, Apple, Telegram; repeated Google identities show one name |
| `login-none@preview.amcore.test`  | No password and no linked accounts; a neutral setup state                              |

These four users are inspection targets, separate from the two demo sign-in
accounts. Linked identities and five security events for the mixed sample are
synthetic. They do not prove external-provider login or a continuous history.
Open **Password confirmations** and **Access changes** on the mixed sample;
the other samples have no seeded security events. Older synthetic events can
leave the current 31-day search window; select their original period in Audit.

Repeating the same command preserves sample edits and deletions, including
removed links. It never recreates a deleted sample or resets its state. If
only these samples changed, repeated preview still succeeds. Login and role
verification applies to the two demo sign-in accounts, not these four targets.
The Console diagnostics do not offer rename, delete or unlink actions; any
sample changes require the relevant supported product action or an admitted
fixture tool, never an ambient database connection.

If sample preparation reports an interrupted result, it refuses automatic
reseeding. After the command has exited normally, keep the data for inspection
or choose a fresh stand ID for initial examples. This message alone does not
require deletion. If an interrupted managed run left a lease or child processes,
follow the recovery procedure before further managed commands. Do not purge
merely to repair an edited sample.

`pnpm stand down --id login-diagnostics` stops this stand and keeps its data.
`pnpm stand down --id login-diagnostics --purge` deletes its proved-owned data
and resources, including later reviewer changes. Purge is a deliberate deletion
choice, not a requirement for inspecting or retaining sample changes.
For a managed command that reports a retained lease, wait for its supervisor and
recorded children to stop. Then use `pnpm stand recover --id login-diagnostics`
to recover while retaining database volumes, or add `--purge` to delete them.
Recovery checks process absence and ownership itself; a refusal is not permission
to remove the lease manually. See [cleanup safety](#target-and-cleanup-safety).
After successful purge, the record remains in state `purged` and its resources
are absent. A purged ID is not reusable; create a new ID for a fresh dataset.

Do not put generated technical secrets, tokens or manifests in commits or shared
reports; the deliberately public demo credentials above are a separate contract.

Runtime records and source snapshots live under ignored `.amcore/stands/` with
private permissions. Source admission uses tracked build inputs plus nonignored
untracked source, excluding `.env*` except `.env.example`, secrets, other worktrees,
dependencies and generated runtime output. Use ordinary files and directories
for build inputs. The snapshot rejects symbolic links along source paths and
leaves the previous snapshot available if copying fails. Linux needs the standard
`/proc/self/fd` interface for source isolation. Refresh rebuilds from current
source while retaining preview data. Unexpected account/role state fails
instead of silently resetting the reviewer's scenario.

### Operator sign-in on a preview

An operator (the `SUPER_ADMIN` role, the person who uses the Operations Console, called the
Console below) must pass a second factor. A new ordinary preview with an enabled Console
prepares MFA in the stand's own disposable database in both placements. It uses an
encryption key for that stand, the active MFA protocol (the same seed the `e2e` stands use),
and the demo operator's enrollment through the real enrollment screen. Enforcement stays on.
No application code and no deployment setting changes, and nothing here is activation
evidence for a deployment. Never switch the check off for a preview; create a new stand instead.

To review the Console as the demo operator:

1. Check that the Console is on: `mode` in `packages/shared/src/config/admin-console.json` is
   `path` or `host`. In `disabled` mode `/admin` answers 404.
2. Create a fresh preview stand, for example `pnpm stand preview --id console-review`. The
   default profile is enough for screens that need only accounts; add `--profile <name>` only
   when the screen needs the data of a profile described in this guide. The command prints the
   product URL, the demo accounts and the stop command, for example `URL:
https://app-<id>.localhost:<port>` and `SUPER_ADMIN: demo.super-admin@preview.amcore.test`.
   The `localhost` address opens only on the machine that runs the stand.
3. Use the portal login for path mode and the Console login for host mode. Sign in as `demo.super-admin@preview.amcore.test` with the
   public demo password. The page asks for a code from an app.
4. Run `pnpm stand code --id console-review`. Use the running stand’s ID instead
   of `console-review` for another preview. It prints one line, for example
   `Operator demo.super-admin@preview.amcore.test: code 123456 (valid for about 21 s)`.
   Enter the digits at once. If the code expired or was used, wait for the next interval before requesting another. The owner needs no
   phone app: whoever has the checkout runs the command, either the owner in a terminal or you,
   who then pass the six digits on in the chat. A code is useless after its seconds run out, so
   share it only for this disposable local demo, never for a production account.
5. Open the checked Console link again if the login redirects to the home page.
   If a sensitive action asks for confirmation, check the account and target.
   Use the operator’s password or a fresh code as requested. Test changes only
   on disposable data with permission. Reload the record to check the outcome
   before repeating an interrupted action.

What goes wrong, and what to do:

| What you see                                         | Cause                                                             | What to do                                                                                                             |
| ---------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Sign-in answers "MFA unavailable"                    | The stand predates operator preparation or uses a special fixture | Keep the old stand and [choose a new ID](#update-or-roll-back-a-preview). Repeating `preview` cannot add operator MFA. |
| `pnpm stand code` says the stand has no operator MFA | Same as above                                                     | Same as above                                                                                                          |
| The sign-in page says "Too many attempts"            | The sign-in start limit, see below                                | Wait about ten minutes, then sign in once                                                                              |
| The code is refused                                  | It expired or was already used                                    | Wait for the next code and run `pnpm stand code` again                                                                 |

Check the stand's creation options, profile and topology, as well as `mode` in
`admin-console.json`. A command can select a host topology independently of that source file.
These are common causes, not an exhaustive diagnosis: if a fresh eligible stand
still fails, inspect its API logs before replacing it again.

The first `preview` run enrolls the operator and keeps the factor secret and the backup codes
in the stand's own directory (`.amcore/stands/<id>/operator-factor.json`, owner-only, ignored by
Git). Never print the file or the backup codes in a chat or a report; the review needs only the
current six-digit code. You never use the backup codes. Later runs sign in with a generated code.
`pnpm stand down --purge` deletes the stand's database, so the saved secret opens nothing any
more; the file stays in the ignored stand directory with the stand record.

The API counts sign-in starts per source: 20 in 10 minutes. The count is kept in the stand's own
Redis: a refresh keeps it, a new stand starts at zero. The sign-ins that `preview` makes by itself
count too, so several rebuilds plus scripted probes in a row end with "Too many attempts". This
is the limit working, not a broken stand. A new stand starts at zero, so creating one is also a
valid way to continue at once.

For the demo operator, include sign-in, `pnpm stand code` and code entry in every Console walkthrough.
For a product operator, use the product profile's verified MFA instructions. The command prints only the demo operator's code.

The `account-mfa-ui` fixture simulates enrollment and cannot prove operator access.
If the saved factor is missing, preserve the old stand and use a new ID.
A manually started web or API process has no managed database protocol, so operator
sign-in is unavailable there.

## Target and cleanup safety

Managed Docker commands use a verified local Unix engine, explicit project/files/
profiles and clean child environment. The final generated override replaces
service environment/ports; host `.env` and inherited remote URLs are not inputs.
API and worker store uploads in the same `local_storage` volume at `/app/uploads`.
Replacing the API container preserves uploads in that volume, including with auto-update.
Postgres has no published port; SQL runs inside the inspected owned container.
Published web/API/Redis/TLS ports bind only to 127.0.0.1. Allocation is bounded;
actual socket binding decides availability. Never kill a foreign port owner.

Full invocation admission requires rendered config, live resource/environment/
network proof and the database's stand UUID marker. Initial metadata bootstrap runs only
after physical ownership proof. Application migration/seed/fixture/test work does
not proceed without the matching marker. Production migration remains seed-free;
test role seeding is a managed-stand operation.

These commands protect cooperative agents against accidental ambient-environment
or foreign-stand targeting. Agents must use the managed entry points for task
stands and fixtures. They do not sandbox arbitrary shell SQL, hostile fixture code
or an administrator controlling Docker. External runtime/network changes can
invalidate browser/API assumptions; per-query SQL proof is not continuous
attestation of every request. Resource disposal still performs fresh checks.

Resource disposal has a separate proof: local engine, recorded attempt, exact
IDs/labels/membership and approved mounts. It does not query Postgres or require
a marker, so failed startup and a broken database remain removable. Unproved
resources are preserved with recovery metadata. No prune, default-project cleanup
or automatic adoption of legacy resources is supported.

A container additionally needs evidence that this Compose allocation created it:
because a container inherits its image's labels, a `docker create` from one of the
stand's own images would otherwise look owned. A container must carry the
`com.docker.compose.container-number` label and a `com.docker.compose.project.working_dir`
equal to the stand source snapshot (or one of its earlier approved snapshots), labels
Compose sets on containers it creates and an image never carries. A container without
them is not adopted: cleanup refuses and preserves it and the images it uses.

### Built images and unresolved builds

The images a stand builds (`migrate`, `seed`, `api`, `worker`, `web`) carry the same ownership
labels as its containers, through `build.labels` in the generated override. Purge
(`down --purge`, `recover --purge`, `down --orphan --purge`, the end of every Docker
e2e run, and `closeout`) removes only images that pass a physical proof: the stand's
UUID, attempt and worktree labels, a Compose project label that matches when present,
and references that are all among the stand's own generated
`<project>-<service>:latest` names (a dangling generation has none). One image may
carry several of them: some engines (the classic image store on Linux) merge identical
builds, so `api` and `worker` become one image with two names and a single service
label, which is why the service label is not part of the proof. Discovery is a
label census (`image ls -a --no-trunc`), so older generations and partial or
interrupted builds are found even when the stand's current image map does not list
them. Images are removed last, after the stand's containers. An image that carries
several of the stand's names is untagged name by name, but one own name stays as an
anchor until the final removal by full image ID (the engine deletes an image together
with its last remaining reference, whatever it is, and refuses while a second one
exists). The ownership proof is repeated before every step, and each name is resolved
to the proved image ID before it is untagged. Nothing is forced and parent images are
never pruned. A foreign tag or alias present at the start, or any container in any
state that uses the image, refuses removal before the first image change. Containers are
inspected by full ID. If an unrelated container disappears after listing, cleanup
skips it only after a successful fresh inventory confirms its exact ID is absent.
Incomplete inspection, permission or transport errors still refuse disposal.
For an image mounted as a directory (`type=image`), cleanup checks the original mount source
at that destination. A tag can move. If Docker cannot establish the exact
image ID, cleanup reports the container and keeps the images. This can
prevent image removal for other stands on that engine, including E2E cleanup.
Ask the container owner to check the mount. Ordinary stop and queue admission
remain available. Accepting build risk cannot override a removal conflict.

Docker can refuse removal if a new consumer or alias appears during cleanup.
Some own names may already be gone. An alias check depends on
the retained anchor: a dangling image has no own name and therefore no anchor, so a
single foreign alias added to it after the last proof becomes its only reference and is
deleted together with the image. Docker has no compare-and-delete, so a name rebound,
or an alias added, between a check and the operation that follows it cannot be
excluded (the length of that interval is not bounded here); this is the same
cooperative boundary as the rest of the stand tooling. Success requires a fresh census
proving absence; a zero exit status alone is not proof.
Base images that Compose or Testcontainers pull (`postgres`, `redis`, `node`,
`testcontainers/ryuk`) are never labelled and never touched. Ordinary `down` and a
source refresh keep the images so a restart stays fast. Images built before this
behavior carry no labels and are left alone; removing them is a deliberate manual
step outside the managed commands. Image removal frees the engine's image records;
the disk actually recovered depends on shared layers, and the BuildKit build cache
(including the pnpm cache mounts below) is a separate store these commands do not touch.

The stand records its explicit build before sending the command to Docker.
Managed startup uses the resulting local image IDs. If a required image is
missing, startup reports an error instead of triggering a new build from
`compose up` or the seed command.

To stop a foreground stand during its build, press Ctrl-C once. Application
startup stops and the current build may take minutes to finish. Press Ctrl-C
again to force interruption. The queue retains the slot if Docker's outcome
is uncertain. Once Watch is ready, Ctrl-C stops Watch and keeps the stand.
Local E2E follows the same first-signal rule. CI and configured deadlines
can interrupt the build immediately. Only a fresh stand with a port conflict
during container startup retries with a new allocation, up to three starts.

For a detached mobile preview, `pnpm stand down --id <stand-id>` requests the
same stop. It can wait more than 30 seconds for an active build. Ctrl-C cancels
the wait and any pending cleanup in that command. The owner still handles
the stop request. Check `pnpm stand status --id <stand-id>` before restarting
or recovering the same ID.

The stand accepts a successful Compose return if it sent no signal to the build.
It also records cases where the command could not have been sent. If the stand
exits after saving proof but before closing the queue entry, `down` or `recover`
applies that proof before cleanup. An uncertain error or interruption leaves the
attempt unresolved. Purge removes what it can prove, reports incomplete cleanup
and keeps the recovery data. Closeout refuses while an attempt is unresolved.
A new build is refused while an attempt is unresolved, and a later successful build never hides
an older one. [Standing queue approval](local-resources.md#use-standing-approval-for-your-own-build)
does not authorize cleanup. Never use purge or closeout to probe a failure.
They can delete volumes before reporting the unresolved attempt. Only with
separate owner approval to delete the data and accept the late export, use
one of the commands below.

```sh
pnpm stand down --id <stand-id> --purge --accept-unresolved-build "<reason>"
pnpm stand recover --id <stand-id> --purge --accept-unresolved-build "<reason>"
```

Use `down` after a cleanup failure with a released lease and `recover` after an
interrupted run that retained its lease. Neither runs migrations, needs the database
marker or an intact original source. The reason is stored in the manifest as an
acceptance record, not as proof of completion. `closeout` verifies physical absence
as usual and reports every accepted attempt and its reason separately (`ACCEPTED RISK`
lines, the manifest's `closeout.acceptedRisk`, and a final message that says only
physical absence was verified): acceptance does not prove that no late image export
remains. It is a maintainer decision: agents must not pass the flag on their own
authority. The [queue has a separate recovery decision](local-resources.md#recover-after-an-interruption).

A removal failure records `cleanup-failed` and the reason in the manifest.
It can coexist with a `pending` build. Earlier removals, including volumes,
are not undone. A failure at the unresolved build check records `cleanup-incomplete`.
Keep the checkout, source and recovery record. Ask the owner of any foreign
container or reference to resolve the conflict. Do not remove it yourself.
Verify the remaining resources and your authority before retrying cleanup.
Only remove the checkout after successful closeout. Neither a queue release
nor acceptance of a late export resolves a removal conflict.

A lease covers startup, admission, tests and cleanup. Competing mutation commands
refuse. Docker E2E runs retain their allocated stand for cleanup when cancellation
interrupts the initial source copy. SIGINT/SIGTERM stops and awaits proved-owned process groups, including
descendants after their direct parent exits, before removing resources. Console
wrappers stop interrupted preparation groups with proved TERM/KILL escalation,
without waiting for inherited streams to close. After startup they forward
cancellation only to their managed runner and await its graceful cleanup;
they retain their own lease and child journal when verification fails.
The wrapper record also names its runner's recovery manifest; wrapper recovery
or closeout refuses an unfinished runner, including one in an external fixture.
Active groups retire only after a complete process census proves their absence;
a bounded count/digest audit records those retirements. Signalling requires a live
member's recorded PID and birth identity. After the [Wi-Fi recovery step](#review-a-preview-from-a-phone-on-the-same-wi-fi),
recovery refuses any remaining recorded processes and ambiguous group identities. A foreign leader with the same numeric
ID is distinguishable only with a different recorded leader birth; it is never
adopted or signalled. New leases also record the supervisor birth. Legacy leases
with a live numeric occupant but no supervisor birth still refuse recovery.
Successful recovery archives the original lease/journal before replacing it;
failed proof preserves resources and makes cleanup incomplete. Do not remove a
lease merely because it is old.

On Linux, supplemental cwd discovery covers readable same-user processes;
ptrace-denied unrelated processes are skipped. Recorded child/group checks and
stand-path command checks still block disposal. This does not contain a deliberately
unrecorded process that hides both its cwd and command identity.

If the original worktree is missing, preserve/restore its private record under a
surviving checkout and use
`down --id <stand-id> --orphan --purge`; this path refuses live worktrees and
unfinished test leases, and proves physical resources before deleting them.
Cleanup failure retains the record; status and diagnostics distinguish failure
from successful disposal.

## Origins, local HTTPS and transport

### Product administration host rehearsal

Use `pnpm stand preview --id product-admin-preview --profile product-admin-three-host`
for separate website, staff and Console hosts. The copy-only fixture sets admin
placement to host mode and renders its matching edge mapping before the build.
`product-admin-console-path` retains Console on the website while isolating staff.
Neither profile changes the authoring placement source or bypasses authorization.

The `product-admin-real-stack` E2E lane targets the staff origin, with the other
exact owned origins available to same-browser checks. Its default fixture is
`product-admin-three-host`; `product-admin-console-path` and
`product-admin-closed-signup` are explicit alternatives. The closed-signup fixture
uses the isolated mail collector and step-free reports to avoid saving email-link
secrets. It is not an owner-preview dataset. Keep provider simulation and actual
provider-registration evidence separate.

For OAuth callback checks, select the E2E-only `product-admin-oauth` fixture
with the staff lane. It mounts a read-only API transport fixture and generates a
client signing key in the disposable snapshot. The fixture covers Apple signed identity tokens and Google/GitHub GET callbacks.
The real provider adapters and application auth path still run. This fixture cannot be used for owner previews;
it does not prove live Apple registration or an external Apple account login.
The staff Playwright configuration selects only the scenarios supported by the
chosen fixture. CI uses the same declared groups through
`node scripts/e2e-ci.mjs staff-oauth`; required inventory checks reject missing
or duplicated host specs. The full Web E2E aggregate includes the applicable
groups, rather than relying on a separate optional job.

For path administration OAuth, use
`pnpm stand e2e --lane real-stack --fixture product-admin-oauth-path -- product-admin-oauth-path.spec.ts`.
This copy-only fixture uses the existing Console-host HTTPS rehearsal and requires
an enabled Console. It keeps product administration in path mode and verifies
its shared website session. That fixture prerequisite does not apply to product
administration in deployed applications.

Staff transport remains HTTPS when Console is disabled or uses path mode.
Origins use different hostnames, not merely different ports. See
[placement and sessions](../product-admin/placement-and-sessions.md) for canonical
addresses and the difference between physical routes and public URLs.

For a bounded nginx TLS ingress check, use
`pnpm stand e2e --lane product-admin-real-stack --fixture product-admin-three-host --edge nginx -- product-admin-edge.spec.ts`.
This flag runs the dedicated wire probe instead of the browser suite. It creates
an owned nginx container with generated snippets, checks nginx configuration,
and uses loopback TLS requests with the configured public Host. It does not
replace browser auth or deployment on your own proxy.

`--edge caddy` (no test argument) asks the stand's own Caddy the same questions, with no extra
container. Use either flag when the build serves one language: the browser suites open
language-prefixed addresses and only prove the default two-language build.

### Browser trust

Each Docker stand has unique `.localhost` hostnames: cookies do not isolate by
port. Product HTTP preview is the default.

Managed HTTP stands set `WEB_INVITATION_LOCAL_HTTP_ORIGIN` to their exact admitted
product origin for invitation continuation cookies. HTTPS stands leave it empty
and use the secure prefixed cookie. This local exception is independent of
`NODE_ENV`; an arbitrary HTTP Host or forwarded protocol cannot enable it.

Console host tests build a sanitized host-mode copy without changing the source
checkout. Console host mode accepts an
optional `ADMIN_CONSOLE_ORIGIN`: canonical HTTPS origin matching
`ADMIN_CONSOLE_HOSTNAME`, including an optional public port. Empty retains
`https://<hostname>`. Host routing still validates the hostname; CSRF accepts only
the exact configured origin. Do not weaken either guard for local testing.

Automated Chromium uses a loopback HTTP/CONNECT relay plus explicit
`--proxy-bypass-list=<-loopback>` to remove Chromium's implicit localhost bypass.
Request contexts configure/inherit their proxy separately. Only exact owned
authorities are admitted; no direct retry, global DNS patch or TLS MITM.
Raw Node probes use scoped lookup/SNI and per-request CA trust. Encrypted Host/path
validation belongs to the application, not the CONNECT tunnel.

The reviewer's ordinary browser does not use the test relay. Use a browser that
resolves `.localhost` to loopback; resolver failure does not justify editing
system DNS automatically. Host-mode fixtures use Caddy's local CA. Tests ignore
that fixture certificate only in their own contexts; installing/trusting a CA in
the reviewer's OS/browser is an explicit one-time owner choice.

## Mocked lane

Mocked/server-mocked projects share one owned Next dev server in a fresh sanitized
source copy. They use a selected loopback port, `reuseExistingServer=false`,
separate `.next` and report paths, frozen dependencies and a shared package build.
No DB/Redis/API is provisioned. MSW server interceptors use the synthetic
`http://api.mocked.invalid` root; missing mocks fail rather than reach an owner's
backend. Next testProxy's process-owned callback channel is separate from browser
proxy admission. Ordinary manual dev output remains independent.

The supervisor uses an allocated 0700 directory under the platform's `/tmp`,
with a short socket path recorded in the admitted run manifest. Child TMPDIR
does not change that location. Normal completion removes it; recovery/closeout
removes a stale socket only after process absence and socket ownership checks.
For the explicit Linux startup proof, run
`pnpm test:stands --linux-startup-proof --test-name-pattern='Linux managed'`.
This requires an already-cached `node:24-slim` Docker image and provisions a
separate Linux fixture container; ordinary safety runs skip it.
The container reads the checkout's panel settings. It prepares its own HTTPS
certificate for host topology and skips TLS preparation for path topology.
The command prints the directory that holds the Playwright JSON report and
any test artifacts. It keeps this directory after the run. Redirect the command's
output to a separate file if you need to keep the full log.

## Compose files

Keep `docker-compose.yml` as the root reference deployment entry point. Optional
prod/web/Console/dev overlays live in `docker/compose/`; specialized fixtures live
in `docker/testing/`. With overlays, put the root file first and explicitly use
`--project-directory <repo-root>`. The Redis-only dev file is standalone:

```sh
docker compose --project-directory . -f docker/compose/dev.yml up -d
```

Production/BYO/backup/observability instructions remain in their existing guides;
managed local commands do not replace those deployment contracts.

## Image build cache and network use

Before building stand images, the managed runner checks for the digest-pinned
pnpm image used by the migrator. If the image is missing, the runner pulls it and
retries transient registry failures before starting the build.

The API and web builds can reuse the pnpm store on the same builder
(`pnpm-store`). The API deployment step also caches registry metadata
(`pnpm-metadata`). The migrator uses separate mounts
(`migrator-pnpm-store` and `migrator-pnpm-metadata`).
These caches live outside the images. A builder can evict them between runs.
Even a source-only edit can then trigger package and Prisma engine downloads.
The builds still use the frozen lockfile and package integrity checks.

pnpm 12 reads these settings from `pnpm_config_*` variables; `npm_config_*` and
`PNPM_STORE_DIR` are ignored, which silently disables the cache mount. Check
`Content-addressable store is at: /pnpm/store/v11` in the build log if a build
downloads everything again.

`docker builder prune` (and `docker system prune -a`) removes these cache mounts and
the next build downloads packages again. Prefer a size cap such as
`docker builder prune --keep-storage <size>` over a full prune, and never prune base
images (`postgres`, `redis`, `node`, `testcontainers/ryuk`) that Testcontainers and
the stands expect to find locally.

## Closeout before removing a checkout

Run `pnpm stand closeout` in the task checkout before deleting its worktree. It
purges every proved-owned local stand, verifies that labelled containers, networks,
volumes and images (dangling and unrecorded ones included) are gone, refuses while a
stand still has an unresolved build attempt, and checks recorded process groups as well as source paths
for survivors; a short or changed process title does not waive group checks.
Kernel cwd inspection also blocks removal for an unobserved, reparented child
under the stand source: `/proc` on Linux and `lsof` on macOS. Inventory failure is
an incomplete check, never proof of absence. Such a child is recorded for manual
inspection, not automatically signalled from its cwd alone.
The common mocked CI runner allows up to ten seconds for natural child exit
before closeout; a survivor still fails the lane and preserves recovery records.
Also verify any external
fixture checkout recorded by the task's specialized proofs. Never delete the
worktree or its recovery records after a failure: closeout is incomplete until
resource/process removal is proved. Retaining a stand requires an explicit owner
decision recorded with its identity, reason and responsible person; retain the
needed source/recovery location too. Preview remains available during acceptance,
then the default closeout removes it.

## API compiler changes

Managed stands retain their isolated resource ownership with the ESM API.
For manual Nest watch sessions, see [API build guidance](../backend/api-build.md)
for asynchronous diagnostics and explicit restarts after configuration/shared changes.
A successful E2E preparation receipt does not certify compiled API freshness.

### Password limiter and visitor relay preview

Run `pnpm stand preview --id client-ip-preview --profile client-ip` in a path-mode
checkout. This isolated profile pins web to an unused address on its owned network;
API trusts that exact peer. Its HTTP browser proxy overwrites x-real-ip and removes
inbound internal claims. It proves wrong-password accounting and aggregate429, then
removes only its explicitly seeded demo keys. It never uses another stand/ingress.
The public preview URL remains useful for ordinary login/settings checks; the
trusted-edge proof runs through the profile's temporary browser proxy.

## Account-security UI preview

Prepare an isolated preview with:

```sh
pnpm stand preview --id account-security-review --profile account-mfa-ui
```

Open its printed product URL followed by `/mfa`, with the locale prefix when
the build serves several languages. The demonstration needs no login. Its managed check verifies only the demo USER
account; it does not attempt password-only operator access. Existing operator
records stay unchanged when refreshing this preview. Use a made-up password.
Scan its public test QR with an authenticator app and enter the current code.
The preview rejects invalid codes. Backup-code examples appear in the demo panel.
The additional examples show password setup and a separate server-issued ticket.

This profile copies a simulated client adapter only into the owned source
snapshot. It refuses a normal worktree, mocked stand or E2E-purpose stand.
It never enables backend MFA, binds a factor or grants account access. Reloading
resets the UI example. Existing demo accounts and normal login remain separate.
Select the saved-codes checkbox, then finish setup. The demo shows that sign-in
protection is on. The managed inspection verifies this result without tracing
or capturing secret steps. Do not treat simulation as backend security evidence.

### MFA in disposable browser tests

Docker E2E stands receive their own generated MFA encryption key. After the runner
validates its lease, database marker and owned resources, it seeds protocol version1
as active in that disposable database. This is test setup, not deployment preflight
or activation evidence. Ordinary Compose deployments never receive this test configuration.
A preview stand gets a separate per-stand variant only for operator sign-in; see
[Operator sign-in on a preview](#operator-sign-in-on-a-preview).

Run the real enrollment, backup sign-in and code-rotation journey with:

```sh
pnpm stand e2e --lane real-stack -- operator-mfa.spec.ts
```

This scenario uses the real API, BFF, Redis and browser. It provisions an operator
only in the owned test database and completes the normal enrollment interface.
It disables trace, video, screenshots and Playwright's automatic error-context
DOM snapshot. It also removes matcher-supplied DOM snapshots from test errors,
while retaining failure messages, stacks and verdicts. Docker E2E uses a step-free
list reporter because HTML step titles can retain filled factor codes. These rules
keep factor seeds and backup codes out of failure artifacts.
Domain success fixtures reset only their disposable MFA source-budget keys before
creating a fresh test account. The guarded executor validates the live invocation
and Redis resource first. Limiter tests use their own setup and retain real budgets;
this reset changes no production limits, factors, sessions or browser authority.
The runner removes the disposable stack after the attempt. A failed attempt remains
failed; test setup does not certify a production deployment.

## Passkey preview

This profile registers an extra probe account even when the demo account exists.
It requires public signup. A desktop HTTPS preview can run with organization
creation disabled. With either panel on a separate host, use
`pnpm stand preview --id passkeys-mac --profile passkeys-user --settings-policy preserve`
on macOS. Check the printed Portal URL for HTTPS before signing in.

Phone access also requires organization creation. For Wi-Fi, run

```sh
pnpm stand preview --id passkeys-review --profile passkeys-user --mobile-ip <private-ip>
```

For Wi-Fi, use the same printed Portal address on both devices. Sign in with the printed
user account, open **Account security**, and add a key. The fixture confirms this
demo user's email. Chromium first proves registration and revocation with a virtual
authenticator. Use a physical device to check the platform prompt, synchronization
and cross-device QR authentication. See [Passkeys](../auth/passkeys.md).
