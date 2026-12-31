# Frontend Testing

Choose the test layer that proves the changed behavior: unit/component,
integration, browser E2E, accessibility or Storybook. Infrastructure integration
uses a separate command because it needs Docker.

## Production typechecking

Next uses `tsconfig.build.json` in development, type generation and production builds.
Restart a running development server after changing that config selection. Application
source, declarations, `next.config.ts` and generated route types remain checked.
Tests, stories, browser fixtures and test configuration are outside the production roots.

From the repository root, build shared prerequisites and regenerate route declarations:

```bash
pnpm --filter @amcore/shared build
pnpm --filter web exec next typegen
pnpm --filter web typecheck
pnpm --filter web typecheck:build
```

Type generation loads `next.config.ts` in production mode. Supply the documented project
configuration first. Use the supported Node/pnpm versions and browser prerequisites from
[Quick Start](../../README.md#quick-start) and [managed stands](../operations/local-stands.md#prerequisites-and-commands).
If generated declarations describe removed routes, stop only your development server,
regenerate current production types, and inspect remaining `.next/dev/types` diagnostics.
Remove stale generated output only in your own inactive checkout; never delete a live
server's lock or another task's output. A clean managed stand supplies isolated output.

Run `pnpm --filter web typecheck` for the complete source, test and configuration check.
It uses the native TypeScript 7 CLI from `@amcore/typescript-config`.
Run `pnpm --filter web typecheck:build` for the smaller production config.
It uses the TypeScript 5.9 compiler installed in the web package, as does Next.js.
Both commands remain strict. Excluded files can reenter through imports.

Next additionally filters `.next/dev/types` roots during production typechecking.
The standalone command retains those roots, and imports can reintroduce them into Next.
Next also filters test-file diagnostics; the complete standalone typecheck does not.
Keep these memberships and diagnostics distinct when investigating different results.
The full check stores incremental state in `.amcore/typescript7/typecheck.tsbuildinfo`.
The standalone build check uses `.amcore/typescript/build.tsbuildinfo`.
Next manages its own build cache.

Run the [production route fragment checks](next-route-cache-patch.md) after a Next.js
update. Use a production build to verify route cache behavior.

## The taxonomy

| Layer                 | Tool                                                                     | Boundary it proves                                                                                                                                       | Where                                                                           |
| --------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Unit / component      | Vitest + `jsdom`, `vi.mock`/`vi.stubGlobal('fetch')`                     | Isolated logic, rendered components with mocked collaborators                                                                                            | `apps/web/src/**/*.test.{ts,tsx}`, co-located                                   |
| Integration           | Vitest + `jsdom` + `msw/node`'s `setupServer()`                          | The real same-origin `/api/*` request contract (URL, method, query params, error shape)                                                                  | co-located, e.g. `*.msw-integration.test.tsx`                                   |
| Infra integration     | Vitest + Testcontainers, real Redis                                      | The BFF session vault's Lua CAS scripts and locking, unreachable by a mocked client                                                                      | `apps/web/src/**/*.integration.test.ts`, `pnpm --filter web test:integration`   |
| E2E — mocked lane     | Playwright, `next dev`, no real backend                                  | Browser-originating requests (`page.route()`) and server-side BFF boundaries (Next's `testProxy`/MSW fixture) — no real Postgres/Redis/`apps/api`        | `apps/web/e2e/mocked/`, `apps/web/e2e/server-mocked/`                           |
| E2E — real-stack lane | Playwright, `docker-compose.yml`'s `local-infra` profile                 | Auth/BFF/cookies/Redis/App Router end to end — the only lane that proves this                                                                            | `apps/web/e2e/real-stack/`                                                      |
| Accessibility         | `@axe-core/playwright`, riding on the E2E layers above                   | WCAG A/AA structural/semantic rules on a fully-rendered page                                                                                             | `apps/web/e2e/shared/axe.ts` helper, used from either E2E lane                  |
| Storybook             | `@storybook/addon-vitest` + `@storybook/addon-a11y`, browser-mode Vitest | Isolated `shared/ui`/feature-flow component states — variant/loading/error/empty/disabled — plus the same axe ruleset at component-isolation granularity | `apps/web/src/**/*.stories.tsx`, co-located; `pnpm --filter web test:storybook` |

No global coverage percentage gate. Confidence comes from the critical-path
flow lists below being real and current, not a line-coverage number — the
same "confidence over coverage" philosophy the backend test suite follows.

## Lint contract fixtures

Lint contract tests use `createLintFixture()` from `scripts/lib/lint-fixture.mjs`.
Create one disposable working-tree copy per test file and register its cleanup.
The copy links installed dependencies and runs the real paired lint wrapper with
unchanged relative paths and policy. It never installs dependencies.
Keep temporary TypeScript probes outside the live checkout: parallel source
inventory guards can otherwise enumerate a probe just before its owner deletes it.
Source guards keep their complete inventory and fail on unreadable source files.

## Production deployment version recovery

From the repository root, with dependencies and Playwright Chromium installed:

```bash
node scripts/run-deployment-version-e2e.mjs
```

Run this separate manual regression before delivery when changing reload recovery,
version checking, Server Action version handling or service-worker recovery.
The CI selection plan assigns the same command when deployment recovery is in
scope. A cancelled build, timeout or transport failure is no production verdict.

This separate, infrastructure-free production lane builds A and B sequentially
in temporary copies, adds different real Server Actions and a custom 500 ms
client timer that swallows failures, then switches one isolated proxy between
standalone builds. It never adds fixture routes to your checkout. Builds and
assertions are visible in the terminal; allow several minutes. Ports 3420–3422
must be free; set `VERSION_E2E_PORT` to choose another consecutive trio. Servers
and temporary copies are removed on normal completion or test failure.

The gate checks A→B without/with a service worker, rollback B→A, repeated deploy,
≤100 obsolete POST per transition, zero obsolete POST during the following
minute, one document replacement, two-minute idle GET budget, invalid/503/stale/
timed-out signals and recovery, stale HTML/manual refresh and the replacement
cap. The timer uses neither a polling helper nor Action preflight. Unit tests
cover request coalescing, cleanup and session guards separately.

This lane does not prove a genuinely frozen/background browser or full-stack
BFF authentication. Test real browser suspension and your CDN/custom worker on
the deployment target; use the real-stack lane below for auth/session flows.
The bundled worker caches only install icons; it must not serve old HTML, RSC,
API/version responses or chunks as an offline application. See the
[deployment contract](../operations/deployment.md#open-tabs-after-a-web-deployment).

## Complete CI E2E locally

Install frozen dependencies and Playwright Chromium, then run from the repository root:

```bash
node scripts/e2e-ci.mjs --all
```

This invokes the same lane commands as GitHub with `CI=true`: forbidden `.only`,
one browser worker per stand and one retry for repeatable fixtures. Initial
organization setup has no retry on the same database: a completed bootstrap closes
that procedure. A new attempt requires a new managed stand. Locally the lanes run sequentially
on one machine; GitHub runs each lane on a separate Ubuntu runner. This proves
matching commands, inventory and settings, not identical OS, hardware or cache timings.
A nonzero, cancelled or missing lane cannot produce a successful aggregate result.
Mocked completion waits up to ten seconds for short-lived source processes to
exit naturally before verified closeout. A remaining process or unavailable
ownership inventory fails the lane and retains recovery; unproved children are
never killed to make the check pass.

The lanes are safety/transport, both mocked projects, ordinary path-mode tests,
disruptive path-mode tests (entire runtime-settings/background-work files), and
HTTPS host tests when the Console is retained. Every Docker lane owns fresh
Postgres, Redis, origins, volumes, lease, marker and cleanup. Keep `workers: 1`:
Redis pauses, runtime-setting revisions and registration IP budgets are shared
within a stand. Unique emails do not isolate those mechanisms.
The Console vault-stall case uses one 40-second Redis pause for four isolated
browser sessions. It retains anonymous, invented-cookie, ordinary-user and operator
access/privacy checks, followed by denial and operator-board recovery. It does not
provide a second independent outage. All during-stall checks must finish within
40 seconds measured before the pause command. Every created context is closed,
including after setup or assertion failures; cleanup errors retain the original failure.
Domain fixtures reset only their known MFA source and browser-probe IP budgets
on the leased disposable stand before an independent journey. Limiter tests do
not use these resets. Domain success is not a production capacity measurement.

Run one lane with `node scripts/e2e-ci.mjs path-standard` (also `safety`, `mocked`,
`path-disruptive` and `host` when applicable). New ordinary specs automatically join
`path-standard`; runtime-settings/background-work specs join `path-disruptive`.
Product-administration specs use declared fixture groups from
`scripts/product-admin-e2e-plan.mjs`. The starter includes `staff-oauth`.
Configured product CI takes only profiles marked `configured` from this list.
Each spec belongs to one profile. Missing declared files fail inventory checks. Signed path OAuth
uses its dedicated fixture, outside ordinary path groups. These fixtures prove
application transport and verified identity handling, not live provider registration.

The configured runtime browser plan adds one Console fixture when Console is
enabled. Path mode runs the summary fixture. Host mode runs the closed-signup
OAuth fixture. A UI-only plan adds neither fixture. With Console disabled,
the ordinary browser group checks that both the page and its API reject an
authenticated operator with HTTP 404. The runtime plan requires a report
matching the selected fixture cases before Web E2E can succeed.

For Console on the site, run
`pnpm stand e2e --lane real-stack --fixture console-summary -- admin-overview.spec.ts -g "summary fixture"`.
This keeps the staff placement. A separate staff host uses HTTPS. Check the
operator's summary with partial and unavailable sources, then follow the metrics
link to the local Grafana dashboard. Verify 11:45–12:15 UTC on 2026-10-25.
Grafana listens on a separate loopback port. The internal fault source has no published port.

For a separate Console host, verify closed signup with
`pnpm stand e2e --lane console-real-stack --fixture console-closed-signup-oauth -- invitation-closed-signup.spec.ts`.

The separate `setup-cli` lane proves closed-registration installation with the
compiled command and an actual captured recovery email. It always applies.

`setup-console` adds the same initial lifecycle through the retained HTTPS Console.

Both use fresh `organization-setup` fixtures. Ordinary registration-dependent tests
remain in their original stands. See [initial installation proof](../operations/local-stands.md#initial-organization-installation-proof)
for scoped commands and the internal-only mailbox boundaries.
Before grouped execution, the runner collects Playwright's full and selected
inventories, rejects missing/duplicate tests and writes `inventory.json` under
that stand. Full original `pnpm stand e2e --lane real-stack` remains available.
Successful and failed GitHub lanes retain reports/test results/inventories for
seven days; inspect retries separately from clean passes. The unchanged mandatory
`Web E2E` result requires every applicable lane to succeed.

### Write a browser test for the product settings

During a [release update](../operations/updating-a-fork.md#check-for-losses-during-an-update), check group membership and skip reasons before building.
When you split a mandatory case, follow [the fork replacement procedure](../operations/ci-security.md#replace-a-mandatory-browser-case-in-a-fork).

For the ordinary stand, record three approved outcomes in
`apps/web/e2e/support/product-expectations.ts`. Review them against the product
requirements before resolving a merge. Never select a passing expectation from
a policy response, a visible button or the implementation. Keep the
[API build requirements](../product-admin/placement-and-sessions.md#set-product-access)
separate. A configurable action can be disabled for a particular deployment.
Special fixture profiles keep their own expectations.

1. Set `publicSignup` for the site's public form. When open, register through
   the form and check 201, logout and return. When closed, check the closed
   notice and refusal at browser preparation before credentials are sent.
   Separately verify a direct registration request with a fresh address returns
   403 `PUBLIC_SIGNUP_DISABLED` and creates no account. Sign in with an existing
   account and exercise invited registration separately.
2. Set `selfServiceCreation` independently. When open, keep the conflict,
   cancellation and lost-reply journeys in each served language. When closed,
   use an admitted actor with a valid session binding. Check 403
   `ORGANIZATION_CREATION_DISABLED` and unchanged organizations, operation
   results and memberships. Set `closedCreationHasMembership` up front. With
   false, expect an empty list. With true, prepare one organization, verify its loaded
   overview and check its link in `?view=list`. Require the disabled message
   and no create button on the list in both cases. Match the bootstrap actor
   to the login ID and test email. Before and after the POST, require no rows
   for the new slug or operation ID and the same exact membership IDs and
   organization IDs for that actor. Use prepared organizations to test selection.
3. Set `colleagueCanUseAdmin` in `product-expectations.ts`. It applies to the
   second ADMIN in `product-admin-adoption.spec.ts`. On a restricted host implement
   `prepareStaffAccess` for test accounts. `ensureAdministrationSession` already
   calls it before host login. Do not prepare the same grant twice.
   For an already prepared, admitted ADMIN, pass `existing = { userId, organizationId }` to
   `ensureAdministrationSession(context, email, existing)`.
   Path mode keeps the site session. On a separate host, the helper passes
   the pair to `prepareStaffAccess(email, existing)`. Keep calls without a pair
   working. Verify the email, both IDs and ADMIN grant before writing. Reject
   mismatches without creating a fallback organization. Reuse an identical
   active grant without writing. ADMIN alone need not grant staff access.
   Clean up owned data on failure too. Never grant access just to get past a denial.
   If the second ADMIN lacks panel access, check that this ADMIN's panel login
   returns 403 before removal and leaves no staff session. Issue the key through
   the API as that ADMIN with the `read:Organization` scope. Use the issued
   key to call `GET /api/v1/organizations/{id}` and expect 200. Remove the
   colleague through the UI. Repeat the same GET with the same key and expect 401.
   Keep UI issuance by an admitted ADMIN creating their own key in
   `own-api-keys.spec.ts`.

In `organization-roles.spec.ts`, count deletion POSTs from before the dialog.
Require one for the created role after confirmation, with status 200. Only
accept a list GET started after that response for the same organization and
page. Expect 200 and an empty custom list. On a list 429, require
`RATE_LIMIT_EXCEEDED`, a positive `Retry-After`, a read error and no empty
state. Wait for Retry to become available. One click may recheck the session
and access, then must fetch the list once with 200 and show the empty state.
Fail on another 429, a failed access check or any replay of the deletion.

After each successful one-time disclosure, reload and find the created row
for the expected organization. Check that the secret
is absent from HTML and live field values. Report only boolean results. Keep
credentials out of errors, traces, video and screenshots.

Record each lost guarantee and its tested successor when changing these choices.
Run the selected cases and compare actual actions and state. A prepared login
cannot prove registration. An API-issued key cannot prove UI disclosure.

Prepare a test account on the owned E2E stand when account creation is outside
the scenario. Sign in through the product form. Keep separate browser scenarios
for any registration and invitation paths the product supports.

For an ordinary site login, use `signInPreparedAccount` from
`e2e/real-stack/helpers.ts`. It creates a fresh account, submits the form,
checks the initial login POST returned 200 and waits for the home page.
It returns the ID from setup. Compare it with an independent lookup such as
`getUserId(email)` in `console-real-stack/api-keys.spec.ts`. To prove who
signed in, check 200 and `user.id` from that session's `/api/auth/me`.
For an existing account use `loginViaUi`. Required Console MFA expects 202
before completing the challenge. Never accept 202 as ordinary login success.

Set email verification independently of signup and staff policy in
`e2e/support/product-expectations.ts`. Use `ordinaryAccount` where the
scenario selects that fixture, e.g.
`signInPreparedAccount(page, email, { ...ordinaryAccount, name })`.
Use `threeHostAccount` in `product-admin-host.spec.ts`. Each sets
`emailVerified` to true or false. Omitted values still default to true.
Pin the value explicitly when testing verification itself. Check the stored
value for the test email. On the three hosts prepare staff access once for
the member after creation, before staff login. Keep the buyer and Console
operator outside that grant. During a vault stall check the exact localized
`messages.dashboard.unavailable` or `messages.common.temporarilyUnavailable`
on the Console origin, alongside the service refusal and recovery.

Keep membership and permissions next to the scenario that requires them.
For example, the personal key inventory uses two organizations for filtering.
The account must be able to create a key in Alpha and read its keys in Beta.

```ts
import { prepareAdminOrganization } from '../support/organization-account'
import { preparePasswordAccount } from '../support/password-account'
import { TEST_PASSWORD, uniqueEmail } from './helpers'

// Inside the test in apps/web/e2e/real-stack/.
const email = uniqueEmail('key-inventory')
const userId = await preparePasswordAccount(email, TEST_PASSWORD)
const alpha = prepareAdminOrganization(userId, 'Alpha keys')
const beta = prepareAdminOrganization(userId, 'Beta keys')
```

Replace these fixture calls where your fork provisions accounts or assigns
organization access differently. Use the resulting IDs to seed and select the
test records. For the inventory, grant the product's create permission in Alpha.
For the nested organization picker in `own-api-keys.spec.ts`, grant access to
both organizations on the default locale. Check the actual organization options
after sign-in. In path mode, use a session on the product origin. In host mode,
use `ensureAdministrationSession` to sign in on the administration origin.

Use the product's actual public and protected screens for security checks.
For a protected home, check guest access to the home and to a second protected
route in separate contexts. Use the sign-in screen for the guest CSP check.
For a public home, check guest access to two protected routes and use the
public screen for the guest CSP check. After sign-in, check CSP again during
an interaction on the protected screen. Reuse the helpers in
`e2e/shared/protected-navigation.ts` and `e2e/shared/enforcing-csp.ts`.

Put a live product browser spec in `apps/web/e2e/real-stack/`. The ordinary
PR workflow discovers new cases there. It assigns the sign-in example below
to `configured-standard`. The `path-standard` command above runs the separate
local path variant.
For product URLs use `productPath` and match text with `messages` or
`messagesForLocale(locale)`. For example, navigate to `productPath('/login')`
and use `messages.auth.email` to find the email field.

The managed Playwright and Lighthouse contexts use the stand's default locale.
For a language negotiation test, override the browser locale explicitly.
Use the page locale to find form labels and the stored account locale to check
the post-authentication URL.

For example, create `apps/web/e2e/real-stack/sign-in-email.spec.ts` with this test:

```ts
import { expect, test } from '@playwright/test'
import { messages, productPath } from '../shared/product-settings'

test('sign-in asks for the account email', async ({ page }) => {
  await page.goto(productPath('/login'))
  await expect(page.getByLabel(messages.auth.email, { exact: true })).toBeVisible()
})
```

After opening a PR, check **CI selection** for the browser family and
**Web E2E plan** for the assigned group.
Open the assigned **Web E2E (<lane>)** job. Open its
**Run isolated E2E lane** step and search for the test title. The live stand
reports individual results in the log and keeps the HTML report disabled
because it can retain one-time codes. **CI required** reports the final outcome.
Share the case name and outcome in public discussion. Review and redact
logs before sharing them, and keep raw traces and session state private.

For a product administration page, use `productAdminPath`, `productPath`
and `productAdministrationOrigin()`. After registration on the site,
`ensureAdministrationSession(context, email)` signs in to a separate staff
host when needed. Use `consolePath` for the path Console. A host Console uses
its own origin and login. Keep checks for source-disabled Console under an
authenticated operator on the product origin.

Declare conditional applicability when Playwright collects tests. Use
`requires:multiple-locales` for a test that needs a language switch.
Use `requirePathConsole()` or `requireDisabledConsole()` from the shared
Console applicability helper to declare the corresponding Console condition.
The planner checks the prerequisite against product settings.
A selected case must run and pass. Treat a missing prerequisite on an
assigned stand as a failure. Add host Console tests under
`apps/web/e2e/console-real-stack/`. For mocked projects and unsupported
placements, see [CI selection modes](../operations/ci-security.md#selection-modes).

## Lighthouse audits

Use Lighthouse to inspect loaded pages in a production build. It reports performance,
accessibility, best practices and SEO. Automated accessibility defects and failed
resource/indexing expectations fail the audit even when a category score is green.
Timing, category scores and image opportunities are information, without new score thresholds.
Manual checks remain unverified. Existing axe, translation and JavaScript budget checks still apply.

### Prepare and run locally

1. Install the frozen dependencies with the supported Node/pnpm versions. Start Docker.
2. Run `pnpm audit:web:browser`. This verifies the pinned Chrome binary in the shared
   Puppeteer cache. It downloads only a missing admitted version. A hash mismatch
   stops preparation; it never deletes a cache or silently selects another browser.
3. Run `pnpm audit:web:plan` to inspect enabled scenarios and their owning lanes.
4. Run `pnpm audit:web path-standard` from the repository root. It creates a new
   isolated managed stand, builds once and runs the assigned audits. It does not
   replace the ordinary E2E suite. No arbitrary URL, owner preview or `.env` target is accepted.
5. Open the printed `index.html` in your browser. Select **Open full report** for a page.
   See [finding reports](#find-and-open-lighthouse-reports) for local and CI results.
   Read the original bundle's `manifest.json` for exact source/build and policy outcomes.

```text
Plan -> own build and fixtures -> actual-page identity -> Lighthouse
     -> validity and defect policy -> safe bundle -> owned cleanup
```

Identity/access probes use the measured browser context's Node request transport
through the managed relay. They do not appear as page-originated requests in the
Lighthouse network log. Probes reject redirects, timeouts and changed auth cookies.
Anonymous login expects an external profile401; a page-originated401 remains a
failure. Authenticated documents must carry the captured session/audience binding
before, during and after navigation. An intermediate refusal cannot be cleared by
a later successful return. These checks still consume backend work; comparisons
must use the same probe schedule for both versions.
The pinned Lighthouse configuration awaits the full measured-document check before
its native BFCache departure, then checks the return. Native BFCache collection is
retained; its departure is postponed, outside sensitive trace capture. Verify the
configuration and ordering contract when upgrading Lighthouse.

A stopped stand created by this audit command can be reused with
`pnpm audit:web path-standard --reuse <stand-id>`. The runner first compares every
application/package/Docker/patch input, root manifest and lockfile with its frozen
snapshot. Changed compiled inputs require a new build. A host-only tooling repair
can update the stopped snapshot's scripts while retaining the exact image IDs.
The manifest records the original build-source hash and the current tooling hash
separately. Recovery must first prove all old children absent. This option rejects
preview-purpose and non-audit stands; it is unavailable in CI.

The command prints its exact stand ID. It stops containers and the network after
completion but keeps its owned images/volumes for report review and verified reuse.
When review is complete, run `pnpm stand down --id <stand-id> --purge` to delete
those resources. This command must name the audit's ID. Preserve unrelated stands.
After a crash, first follow managed recovery without `--purge` if the build is
needed for reuse. A live or unproved child blocks recovery and cleanup.

The pinned browser platforms are Linux x64 and Apple Silicon macOS.
On Linux, install system dependencies with
`pnpm --filter web exec playwright install --with-deps chromium` before the audit.
This may require administrator rights. Chrome also needs a working Linux sandbox.
Ubuntu can restrict user namespaces for downloaded binaries; follow the
[Chromium AppArmor guidance](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md)
to admit the exact pinned executable. The disposable GitHub runner does this only
after Chrome reports `No usable sandbox`, then checks namespace and seccomp isolation.
It does not disable the browser sandbox or the system-wide AppArmor restriction.
A pinned binary hash alone does not prove that these prerequisites work.
On `browser-launch` failure, preserve the
safe run/stand identity and ask the maintainer to diagnose the Linux prerequisites;
do not remove a verified browser cache or assume a successful measurement.
Other platforms stop with `browser-platform-not-admitted`; admit their binary hash
and runtime compatibility separately. HTTPS stands use the existing managed relay
and disposable certificate. No production CSP or authentication bypass is added.

For local audits, `path-standard` owns anonymous login. It also owns
members in product-administration path mode. In product-administration host mode,
run `pnpm audit:web staff-oauth` for members on the staff origin. That lane uses
real sign-in. On a restricted host, implement [`prepareStaffAccess`](#write-a-browser-test-for-the-product-settings).
The audit calls it once for the measured user before staff sign-in. Keep the grant
separate from organization roles. Stop on failure. Do not grant it to the
comparison user or the Console operator. The members page uses the staff
session on its own host and the site session on a path.

The audit prepares a `SUPER_ADMIN` operator for the enabled Console.
The Console Overview belongs to `path-standard` in path mode.
In host mode, run `pnpm audit:web host` for its separate owning stand. Canonical
URL helpers resolve the configured locale and slug. On the site, the operator
uses the site session even with a separate staff host. Check HTTP 200 and the
user ID from `/api/auth/me`, then HTTP 204 from `/api/console/access`.
On the Console host, require the Console session, MFA and HTTP 204 from `/api/access`.
Disabling Console keeps product audits.

Configured CI runs login, members and site Console in `configured-standard`.
A separate Console host uses `configured-console`.

At most three initial scenarios and three existing owning lanes apply. Each owner
reuses its own production build/stack and runs one audit per assigned scenario.
Mocked, disruptive, setup and other integration lanes do not silently run audits.
`node scripts/e2e-ci.mjs --all` retains all applicable ordinary E2E lanes and adds
only their explicit audit assignments. Local execution stays sequential. Each local
lane starts its own preparation/audit/finalization clock when that lane begins;
earlier lanes do not spend its budget. Hosted lanes preserve AMCORE_CI_EPOCH
from the enclosing job, including time already spent in setup. Retries do not
restart either clock.

### Find and open Lighthouse reports

Run the registered-page checks using the setup and owner commands above. Local
`audit:web` checks the selected owner scope; `node scripts/e2e-ci.mjs --all`
includes all applicable ordinary E2E lanes and their assigned audits. Audit success
does not replace ordinary E2E success. Keep each run/attempt separate.

#### Local results

1. Wait for the command's report location. Open its printed `index.html` in your browser.
2. Find the page by its name or route. Read its measurement/policy result and four category scores.
3. Select **Open full report**. This opens the complete Lighthouse HTML, including audit details.

The index describes the pages included in that command or completed local run.
If your project assigns pages to separate owners, use `pnpm audit:web:plan` to see
which commands apply. Do not treat a single-owner index as all-project coverage.
The original HTML/JSON bundle remains at the printed bundle location.

#### CI results

You must be signed into GitHub with read access to the repository. Wait until
the selected run finishes before deciding whether an expected result is missing:

1. Open the repository's **Actions**, select **CI**, and open the required run and attempt.
2. On **Summary**, find **Lighthouse — expected pages**, produced by the planning job. This is the full inventory for that run/attempt, including pages whose owning job produced nothing.
3. For each expected page, find its matching **Lighthouse — results** entry for the same run/attempt and owner. Use **Download reports** when that entry offers it, then extract the complete ZIP.
4. Open the extracted folder's `index.html`. Select **Open full report** for the desired page.

```text
Actions -> CI run / attempt -> complete expected-page inventory
        -> matching result -> Download reports -> extract ZIP
        -> index.html -> Open full report
```

The expected-page table is labelled **Expected only — result not confirmed here**.
It does not prove that any audit ran or passed. After the run finishes, an expected
page without a matching result is **Result unavailable / run incomplete**. This
includes a job skipped, cancelled or stopped before it wrote any output. The page
still appears in the planning job's inventory. It has no confirmed score or report;
another page's report or an older attempt cannot replace it.

If the planning job failed or no validated current inventory exists, coverage is
unavailable. The existing **Web E2E** aggregate reports **Lighthouse — coverage
unavailable: expected inventory was not produced** before preserving the failure.
If that diagnostic could not run either, the absent planning inventory still means
coverage unavailable. Inspect the failed planning job; do not infer an expected
page list or complete coverage from the surviving reports.

Several owning jobs can produce several report archives. Each result entry points
to the archive containing that page. If a summary link is unavailable, use the run's
**Artifacts** section and the exact `web-lighthouse-<run>-<attempt>-<owner>` name
shown with the results. You do not need to write a program, parse JSON or unpack
`payload.json.gz` to view a report. That file supports machine verification.

Extract the complete ZIP before opening the index; links may not work inside an
archive preview. Keep its HTML files beside `index.html`. The full Lighthouse
reports open as local files; this requires no report server or public hosting.

#### Understand incomplete or failed results

**Passed** means the measurement is valid and its mandatory policy passed.
**Audit failures** still offers a full report when the measured page was valid and
the report passed safety checks. A green category score can coexist with a failing
individual audit; inspect its full details before deciding what to fix.

**Invalid**, **Not run** or **Incomplete** does not mean zero score or success.
An owner-provided index explains the bounded reason and omits the report link
when no safe full report exists. If the owner emitted nothing at all, use the
planning inventory to identify its missing expected page; no owner index will exist.
Failed sign-in/MFA/setup content is never offered as a report.
Readable reports from other pages do not make that incomplete run successful.

To diagnose the cause, open **Web E2E (\<owner\>)** in the same CI run/attempt
and read its failure log. Locally, read the command's failure output.
The index shows the measurement state; it does not reproduce the complete job log.

Artifacts expire after seven days, subject to repository retention policy. If a
link is unavailable, confirm the selected run/attempt and your repository access.
Use the matching artifact if it still exists. If upload failed or the artifact has
expired, preserve the incomplete result and follow the existing maintainer recovery
path; a different attempt does not retroactively complete this one.

The index and raw scores do not certify manual accessibility, unopened page states,
stable timing or image-transfer performance. Hosted compatibility, real artifact
transfer and cost still require the separate admission described below.

### Interpret a failure and recover

The runner verifies the expected account, audience, origin, path and loaded data
before and after navigation. Credential setup, MFA, expired sessions, wrong accounts,
error views and incomplete content cannot become successful measurements. Only the
explicitly empty anonymous login form may enter a report. Credentials, cookies,
session states, traces and arbitrary browser exceptions stay outside the export allowlist.

A required HTTP429 response makes the measurement invalid. Diagnose the exact
request and budget from the admitted stand's metrics and bounded fixture observations
before changing pacing. Do not disable production limits or retry until green.
An invalid measurement differs from a valid report with a policy failure.
There is no supported automatic429 reset or post-stop metrics replay. Stop and
retain the safe run ID, stand ID, manifest and failure stage for the maintainer.
The maintainer must correlate the failed request with server evidence and
`rate_limit_decisions_total{policy,outcome,role}` from the owned runtime; see
[observability metrics](../operations/observability.md). That counter alone cannot
identify a request or exhausted key. Missing evidence stays unresolved. Any new
diagnostic runtime needs its own authorization; it cannot repair the old result.

Missing labels, button names and applicable image alternative text fail individual
accessibility rules. A green94 can therefore fail. A private page must retain noindex;
a public descriptor must match the product's actual indexing configuration. Do not
open a private page to improve Lighthouse's raw SEO score.

Each case has a 90-second deadline including fixture setup, sign-in and output.
The [audit phase](#ci-evidence-and-admission) allows 10 to 15 minutes, including 30 seconds for export.
Termination gets 30 seconds and cleanup gets 120 seconds. The runner preserves
all earlier failure causes. On cleanup-incomplete, inspect the exact new stand and
use the [managed recovery procedure](../operations/local-stands.md); never prune
unrelated resources. Keep reusable dependency/browser caches. A tool error does
not authorize rebuilding an unchanged application or deleting an admitted cache.

Local acceptance can use `pnpm audit:web path-standard --acceptance` on a fresh
stand whose owner includes members. It adds controlled wrong-user, failed-login,
mid-audit expiry and forced sign-in/audit stalls. These controls use only its own
fixture and private temporary browser state. They are acceptance checks, not
extra default audits or throughput measurements.

### Extend downstream coverage

The generic catalogue is `apps/web/e2e/lighthouse/catalogue.json`. Each scenario
specifies its stable ID, readable `label`, scope, route template, indexing expectation and required
individual audit IDs. Reserve `index` for the report list; use another scenario ID. The admitted `requiredAudits` IDs are `label`, `button-name`,
`image-alt` and `is-on-https`. These are binary rules: score1 passes and score0 fails,
including HTTPS outside accessibility. Required manual/informative/N/A results fail;
a required numeric or metric-savings result is invalid. Unknown, duplicate or
unsupported IDs fail catalogue admission with `unsupported-required-audits`.
Timing/image-delivery opportunities cannot become required rules. A new mandatory
ID needs explicit admission to `scripts/lib/lighthouse-required.mjs` and matching
policy tests; listing it only in a descriptor is insufficient. Applicable
accessibility rules still run even when absent from `requiredAudits`.
Keep fixture/readiness changes in the test adapter. Do not
create product endpoints or put Node tooling in application runtime imports.

The catalogue's coverage rows classify every built page family as `audited`,
`representative` or `excluded`. Representatives name an existing scenario and state
what remains unverified. Exclusions require a concrete reason. A representative
cannot certify unopened dialogs or independent page content. Unknown, removed,
duplicate or unclassified built routes fail. The collector reads the actual
version-checked Next manifest from the same production artifact; it does not treat
the catalogue as proof that a page was built or visited.

After updating the catalogue, run `pnpm audit:web:plan` and `pnpm test:lighthouse`.
To inspect actual coverage after a production build in the same checkout, run:

```sh
node --input-type=module -e "import {collectCoverage} from './scripts/lib/lighthouse-coverage.mjs'; console.log(JSON.stringify(collectCoverage(process.cwd()), null, 2))"
```

An unknown page fails with `missing-or-empty-coverage`; a stale or duplicate row
fails with `duplicate-or-stale-coverage`. Add or correct the exact family shown by
the built manifest, then rerun this collector. Run the assigned `pnpm audit:web <lane>`
on a fresh stand to prove fixture/readiness and actual navigation. Collector success
alone does not prove an audit. Check route budgets against that same production build.

Register optional shared contributions through existing ownership seams. Test the
actual generated output's full authoring types with `pnpm --filter web typecheck`,
production build, route budgets and runtime. A single-EN product checks its own EN
composition; it need not manufacture an RU product. Changes to the upstream
initializer or shared adapter additionally require a separate generated single-RU
copy, full authoring typecheck and its own build/budget/runtime evidence. Adding scenarios changes cost; admit the revised count
and owning lanes explicitly rather than extending a phase silently.

### CI evidence and admission

The existing Web E2E aggregate requires every original lane outcome and the exact
current-run/attempt status envelopes. Non-owners explicitly report N/A. Owners
upload a bounded viewing folder with unchanged native HTML, `index.html` and the machine
`payload.json.gz` archive. Envelopes bind artifact IDs and archive/manifest/index hashes. The
aggregate independently resolves ownership, retrieves those IDs and checks hashes,
source/config/build identity, coverage and scenario outcomes. Earlier test, report,
transfer or cleanup failures remain failures.

CI starts the clock before checkout. Setup steps still check the 20-minute budget.
Browser lanes without Lighthouse get 20 minutes for setup and tests combined.
Lighthouse must start by minute 25. For starts after minute 20, the log shows
the delay and time left. Audits have up to 15 minutes and must end by minute 35.
For example, starting at minute 24 leaves 11 minutes for audits.

Job limits are 40 minutes with audits, 25 without and 5 for the aggregate.
Browser jobs reserve 30 seconds for termination, 120 seconds for cleanup,
90 seconds for transfer and one minute for status and action post steps.
Exhausting a phase fails the run. Report pairs allow 8 MiB. The full upload,
including the payload, HTML and index, allows 256 MiB and 200 files for seven days.
Transfer and aggregate actions use absolute phase deadlines in addition to GitHub's
minute-based fallback. No phase spends the owned termination/cleanup reserve.
Hosted cold/warm cost and real upload/download/hash admission must pass before CI
adoption. Tracked workflow configuration alone proves neither hosted compatibility
nor live repository enforcement. See [CI security](../operations/ci-security.md).

There is no supported manual re-upload/reclassification or standalone artifact
recovery command. On missing retrieval, preserve the available safe bundle and
status envelope, including run/attempt, artifact ID and hashes. Ask the authorized
maintainer to inspect that run's Actions artifact. Do not count a manual download,
renamed file or later run as the aggregate's original verified retrieval. Expired
or missing artifacts leave that run incomplete; they cannot become a pass.

Before activating this candidate in a fork, the maintainer must obtain authority
for hosted execution and approve a concrete cold/warm sampling plan. Record the
runner, commit/lock/browser/config, original lane outcomes, build/audit counts,
job and phase durations, termination/cleanup durations, archive bytes and artifact
IDs plus upload/retrieval/hash results. Review the measurements against every
candidate reserve and record an explicit admission decision. No universal sample
count or cost is established. Until that review passes, stop before CI adoption;
there is no self-service activation procedure or cost promise.

## Stable accessibility scans

Use `expectNoAxeViolations(page)` from `e2e/shared/axe.ts`. It waits for loaded
fonts, resolves layout and observes finite animations/transitions throughout the
page before running axe once. Nested fades and theme colour transitions are
included; infinite spinners continue and cannot block this wait. A finite paused
or stuck transition fails within ten seconds rather than being silently cancelled.
The helper changes no styles, theme, reduced-motion setting or axe rules.
The scan also waits, for up to ten seconds, until no visible region is `aria-busy="true"`: a pending
control can sit in a stable half-transparent state that animation settling cannot see, and scanning it
reports a contrast failure the person never sees. A region that never finishes loading fails with a
message saying so. A test whose subject is the busy state itself passes `{ allowBusy: true }`. The same
rule applies to counting requests: take the baseline only once the previous step is idle, and compare
request lists with `expect.poll` rather than sampling once.
For session-replacement races, use controlled response barriers for exact request counts;
keep the assertion that old data stays hidden independent of background-event timing.
For a deliberately scoped scan use `scanAccessibility(page, { include, rules })`
from the same module and retain assertions on both violations and scanned nodes.

Assert the intended UI state first (for example a loaded view or an open dialog).
Visual stability does not prove hydration, completed data loading or authority.
Metadata can stream after the visible UI. Before a document scan, assert the exact
expected catalogue title for the selected locale; a nonempty stale title is insufficient.
Do not scan a skeleton when the scenario is meant to prove the loaded form.
Keep normal-motion and reduced-motion behavior checks in their own scenarios.
Oxlint rejects direct runtime imports of axe in E2E outside the shared helper,
with guidance to use it. Genuine final-state contrast violations remain failures;
never fix transient results by excluding nodes, disabling contrast or retrying
scans until one passes. Screenshot `animations: 'disabled'` does not configure axe.

The browser regression covers nested/ancestor finite fades, continuing infinite
motion and a deliberately bad final contrast that must still fail. This follows
[Playwright's instruction to reach the intended state before scanning](https://playwright.dev/docs/accessibility-testing).

## Application alert selectors

Next.js also renders a `role="alert"` route-announcer live region. Browser tests
must distinguish it from the application's error message. Use
`page.locator('[data-slot="alert"][role="alert"]')` for the shared Alert, or scope
the query to the relevant component. Keep assertions for the expected message
and for absence of private diagnostics; do not resolve ambiguity with `.first()`.

`pnpm --filter web lint` rejects direct `page.getByRole('alert')` calls without
options and direct `page.locator()` calls with the bare literal selectors
`[role="alert"]`, `[role='alert']` or `[role=alert]` in every `e2e/` lane.
The guard runs without Docker or a browser. It is a targeted syntax check, not
proof that every selector is unique: aliases, computed selectors and options
still require review and browser verification.

## Unit and component tests

For asynchronous interactions, wait for the rendered result with `findBy…` or
`waitFor`. A mock call proves dispatch, not completion or a React update.
Keep request assertions, but await the UI assertion separately:

```tsx
fireEvent.click(screen.getByRole('button', { name: 'Copy ID: user1' }))
await waitFor(() => expect(writeText).toHaveBeenCalledWith('user1'))
await waitFor(() =>
  expect(screen.getByRole('button', { name: 'Copy ID: user1' })).toHaveAttribute('title', 'Copied')
)
```

Do not replace this wait with a sleep, a larger timeout or automatic retries.

Use the mocking pattern that matches the boundary under test:

- **Hook/query tests** mock the typed client module:
  `vi.mock('@/shared/api', () => ({ authApi: { ... } }))`.
- **BFF Route Handler / DAL tests** stub the global `fetch`:
  `vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(...)))`.

Both are fast and fine for logic/branch coverage — but neither ever looks
at the actual outgoing request, which is exactly the gap the next layer
closes.

A `catchError` (`next/error`) boundary's actual catch-and-fallback behavior
is a third gap this layer can't close: its real implementation reaches
into Next's app-router client runtime, which plain Vitest + Testing Library
does not initialize. Test that nothing throws
in the healthy case here; prove the thrown-child → fallback → `retry()`
path in Storybook instead (`@storybook/nextjs-vite`'s
`parameters.nextjs.appDirectory` mock supplies the context) — see
`shared/ui/section-error-boundary.test.tsx` /
`.stories.tsx` for the split in practice, and
[Server-rendered graceful degradation](./server-rendered-resilience.md) for
the pattern this boundary is part of.

## Integration tests — the real `/api/*` wire contract

`msw/node`'s `setupServer()`, not `msw/browser`'s `setupWorker()`:
`jsdom` has no real Service Worker to register, and `setupServer()` patches
the network client directly — works identically regardless of environment.
Scoped **per test file** (`beforeAll`/`afterEach`/`afterAll` local to that
file), not wired into the global Vitest setup, so it never affects the
unit-test files above.

```ts
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

it('sends page/limit as real query string params', async () => {
  let capturedUrl: URL | undefined
  server.use(
    http.get('/api/auth/sessions', ({ request }) => {
      capturedUrl = new URL(request.url)
      return HttpResponse.json({ data: [], total: 0, page: 3, limit: 5 })
    })
  )
  const { result } = renderHook(() => useSessions(3, 5), { wrapper })
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  expect(capturedUrl?.searchParams.get('limit')).toBe('5') // a vi.mock test never sees this
})
```

Use this layer when a hook/component's behavior depends on what actually
gets sent or on how a non-2xx response is handled — not for every hook;
`vi.mock` unit tests stay the default for pure branch logic.

## Infra integration — real Redis

`pnpm --filter web test:integration` runs Vitest against Testcontainers-backed
Redis. This layer is intentionally narrow: use it when the behavior depends on
Redis semantics a fake cannot prove, such as the BFF session vault's Lua CAS
scripts, locks, TTLs, or atomic multi-step updates. It is excluded from the
default `pnpm test` and needs Docker.

Do not move browser flows here. If the risk is “does a real user session,
cookie, Server Component, and backend work together”, use the real-stack
Playwright lane instead.

## E2E — three projects, two runtime targets

`page.route()` only intercepts **browser-originating** requests — it cannot
fake a server-side `requireSession()`/Redis read a Server Component or
Route Handler makes before the browser ever sees a response. That's the
actual line the E2E split is drawn on, not an arbitrary cost/confidence
tradeoff. In code this is three Playwright projects (`mocked`,
`server-mocked`, `real-stack`), grouped under two runtime targets:
infra-free `next dev`, and the full Docker stack.

### Mocked lane (`apps/web/e2e/mocked/`, `.../server-mocked/`)

No real Postgres/Redis/`apps/api`. `page.route()` for anything
browser-originating; Next's own `experimental/testmode/playwright/msw`
fixture (`next/experimental/testmode/playwright/msw`, gated behind
`experimental.testProxy` in `next.config.ts` — itself gated behind
`PLAYWRIGHT_TEST_PROXY`, which only `playwright.config.ts`'s
`webServer.env` sets, never a real dev/prod boot) for server-side fetches
`page.route()` can't reach.

Public-auth scenarios import `test` from `e2e/shared/auth-test.ts`. Its auto fixture
returns an explicit enabled public signup policy through the server-side proxy;
a browser `page.route()` cannot supply that SSR policy. Scenarios testing closed
or unavailable signup must override that endpoint with their intended response.

Current flows: locale redirect, login/register client-side validation
(no network call reaches the BFF), a mocked API failure rendering the
localized `ApiErrorAlert` fallback, stored-theme persistence/no-flash, the
OAuth entry-point's visibility (shown/hidden based on a mocked `apps/api`
response), and the top route-progress bar's full lifecycle — a real
`<Link>` click, a programmatic navigation, browser Back, a fast/already-resolved
navigation, a modifier-click exclusion, and reduced motion (see
[Top route progress bar](./route-progress.md)).

```bash
pnpm --filter web test:e2e # both mocked projects; no Docker
```

Managed startup isolates source/env/output and never reuses another checkout.
See [local stands](../operations/local-stands.md) for targeting and recovery.

### Real-stack lane (`apps/web/e2e/real-stack/`)

The managed runner provisions fresh Docker Postgres/Redis/API/web, migrates and
seeds its own database, then runs Playwright and scoped cleanup:

```bash
pnpm stand e2e --lane real-stack
```

Current flows: register → authenticated landing → logout; login with real
credentials; forgot-password, reset-password, verify-email, and
resend-verification public-auth actions against the real BFF/backend error
contract; active sessions list/revoke (no revoke control on the current
session); a locale switch persisting to a **fresh session** via
`PATCH /auth/me` (proven by waiting for that specific response, not racing
the client-side navigation against it); the `requireSession()` redirect
gate on two protected routes; and the dashboard app shell — the mobile
(`375px`) Sheet variant and the sidebar's collapsed state surviving a
reload through the `sidebar_state` cookie.

The sidebar cookie is written by the client and read by a server layout.
Use real-stack E2E to prove that complete path. A unit test of either side alone
cannot establish cookie persistence across a reload.

BFF SSE delivery has no automated browser smoke test. Do not claim browser
Pub/Sub coverage from the existing real-stack lane.

Use real-stack E2E for `requireSession()`, cookies, Redis and request-bound
Server Component behavior. Next's bundled Vitest guide
(`node_modules/next/dist/docs/01-app/02-guides/testing/vitest.md`) recommends E2E
for async Server Components because Vitest cannot render them directly.

A narrow unit-test case can render already-resolved output:

```tsx
render(await OverviewPage())
```

Use this only when all server collaborators are mocked and every returned child
is synchronous. It tests conditional composition over the mocked result. It does
not prove auth/BFF behavior or provide general async-component support. A child
with its own real asynchronous work belongs in E2E; do not restructure production
components solely to make this unit-test technique apply.

## Accessibility

Keep `axe-core` and `@axe-core/playwright` on the same resolved engine version.
The unit contract `src/test/axe-version-contract.test.ts` checks the direct and
Playwright resolutions; updating only one package can leave browser checks
enforcing different rules.

For a text link or button, its accessible name must contain its visible text.
Prefer the visible text as the name; when extra context is needed, retain that
text in the name. Test translated names in component tests, and provide a
browser component state with the actual links/actions rendered. Static JSX lint cannot
evaluate all translated or dynamically composed names.

`@axe-core/playwright` — the only actively-maintained option; `jest-axe`
and `vitest-axe` both wrap the same `axe-core` engine but neither wrapper
is actively developed. Rides on the E2E layers above (near-zero marginal
cost once a page is already visited), not a separate tool/dependency.

```ts
import { expectNoAxeViolations } from '../shared/axe'

test('login page has no axe violations', async ({ page }) => {
  await page.goto('/en/login')
  await expectNoAxeViolations(page)
})
```

The shared helper checks WCAG A/AA tags through 2.2: `wcag2a`, `wcag2aa`,
`wcag21a`, `wcag21aa` and `wcag22aa`. Check installed axe tag support when changing
this set.

For a popup, assert its intended open state and call the same helper:

```ts
await page.getByRole('button', { name: /actions/i }).click()
await expect(page.getByRole('menu')).toBeVisible()
await expectNoAxeViolations(page)
```

The helper already waits for visual stability. Follow
[Stable accessibility scans](#stable-accessibility-scans); do not add a second
animation wait just for axe. Explicit settled-state assertions may still use
`waitForAnimationsToFinish()` from the same shared module.

**Session scans distinguish readiness from retained content.** For a settled
scan, first assert the expected rows/current-session badge, `aria-busy="false"`
and the relevant enabled controls. The Sessions-local
`waitForSessionTransitions()` observes finite animations on the tested surface
and its descendants; it excludes infinite animations such as a refresh
spinner. Waiting for a spinner to stop is not a valid pending-state
check.

The real-stack retained-refetch regressions hold an actual authenticated list
response without changing its data. Before releasing it, they assert preserved
row content and counts, `aria-busy="true"` and the existing control feedback,
then call `expectNoAxeViolations(page, { allowBusy: true })` while the response
is still held. After release,
they assert the settled content and scan again. Settings covers both themes. Release and join held
requests, unregister handlers and close additional contexts in `finally`.
Auth, cookies and persistence remain real in this lane.

Run the scoped regressions through the same managed target:

```bash
pnpm stand e2e --lane real-stack -- sessions-readability.spec.ts
```

See [local stands](../operations/local-stands.md); arbitrary baseURL/Compose
selector overrides are no longer supported by low-level real-stack helpers.

When the optional Console is enabled, its retained-refetch tests cover desktop
and mobile in both themes, with the existing refresh spinner and control guards.
They also check the actual initials on the composited header background:

```bash
pnpm stand e2e --lane real-stack -- admin-sessions/readability.spec.ts
```

Use the same isolated-stack configuration for these Console checks.

**This is partial WCAG coverage, not a compliance pass.** Automated
scanning is well-documented as catching roughly half of real issues
(contrast, missing labels, landmark/ARIA misuse — not things like "does
this make sense read aloud" or a keyboard trap a scanner can't judge).
Complements, does not replace, the static token-contrast-pair suite in
`shared/lib/theme.test.ts`; a manual pass is still worth doing before
calling a surface WCAG-reviewed.

## CSP and security headers

Static headers (`Referrer-Policy`, `X-Content-Type-Options`,
`Permissions-Policy`, `X-Frame-Options`, HSTS) and the CSP nonce mechanism
are both environment-independent — deterministic regardless of dev vs.
production — so the `mocked` lane can assert them directly against `next
dev`'s real HTTP responses, fetched via Playwright's `request` fixture
rather than `page.content()` (browsers deliberately zero out a rendered
element's `nonce` attribute once it's in the document, a defense against
reading it back via `innerHTML`/XSS — `page.content()` always reports
`nonce=""` regardless of what the server actually sent).

**"Zero CSP violations during normal navigation" is a real-stack-only
assertion.** `next dev`'s own Turbopack HMR machinery injects dozens of
inline `<style>` tags for its own tooling — a real, observed
`style-src-elem` violation storm that is 100% dev-tooling noise, absent
from the production build. Asserting "zero violations" against `next dev`
is a false negative either way: noisy-red on a correct policy, or silently
passing if loosened to tolerate it, hiding a real future regression.
`e2e/real-stack/csp-nonce.spec.ts` runs this check against the actual
standalone/Docker build instead — the artefact that ships.

**Proving a CSP guard can fail, not just that it's present**, needs a real
HTML-parsed injection, not `page.evaluate()`: Chrome's DevTools Protocol
execution is exempt from CSP entirely (a real, documented Chromium
behavior), so injecting a probe script via `page.evaluate()` +
`appendChild` proves nothing either way. Use `page.route()` to modify the
_served response body_ instead — real content the browser actually parses:

```ts
await page.route('**/en/login', async (route) => {
  const response = await route.fetch()
  const body = await response.text()
  const injected = body.replace('</body>', '<script>window.__probe = true</script></body>')
  await route.fulfill({ response, body: injected })
})
```

See `e2e/mocked/csp-nonce.spec.ts` and `e2e/real-stack/csp-nonce.spec.ts`
for the full pattern (nonce-matching assertions, hostile-inbound-header
regression coverage, the injection proof above) and
[Browser security headers and CSP](./browser-security-and-csp.md) for the
policy itself.

## Dev workflow: verifying a change at runtime

Two views, framework-neutral wording deliberately — this repo doesn't
require one specific agent's browser-automation tool:

1. **The framework's view** — Next's built-in MCP server at `/_next/mcp`,
   which can be bridged through `next-devtools-mcp` in an agent/workspace MCP
   config when that environment provides one. `get_compilation_issues`/
   `compile_route` report whether a route compiles; `get_errors` reports
   client-side and config errors once a browser session is connected —
   **it does not surface server-side Route Handler errors**; use `get_logs`
   (points at the real dev log file) for those.
2. **The browser's view** — whatever browser automation is available in
   your agent environment (navigate, read console/network, read the DOM/
   accessibility tree).

Check compilation/errors first, then drive the page and assert the
intended behavior — the same four-question loop as Next's own
`next-dev-loop` skill (compiles? no server errors? correct in the browser?
does framework-internal state make sense?), without requiring the specific
tool that skill's published form hard-depends on. Some maintainer sessions
additionally install a tool with extra React-internals capabilities
(component-tree inspection, Suspense-boundary analysis) — not named here
because it's tied to one agent environment, not a portable requirement for
every fork.

### Observable long-running checks

Full checks and browser E2E use the [local resource queue](../operations/local-resources.md).

Long-running checks need an observable lifecycle, particularly Docker-backed
builds and E2E tests. If the terminal integration offers a persistent
terminal/PTY session, start the command in that session, retain its handle,
and poll the live output until an exit status is returned. This preserves the
current phase (build, health checks, test execution, cleanup) and detects a
real hang.

Do not background a verification command or redirect its output to a file just
to work around an agent/tool timeout. Those approaches obscure its state, and
an outer transport timeout can terminate the parent process while the runner's
cleanup executes. That is **transport interrupted — no verdict**, not a pass or
failure. Confirm that the owning process stopped and managed cleanup finished
before starting a fresh observable run.

`pnpm test:console-session-e2e` is the reference case: it builds an isolated
Compose stack, waits for it to become healthy, runs Playwright against the
HTTPS console host, and tears the stack down in `finally`. Run it as a single
foreground command and observe all four phases; do not manually start a second
copy while its cleanup is still removing containers, networks, and volumes.

In an agent environment with a process sandbox, run `pnpm --filter web build`
with the required user-approved escalation. A sandbox hang, a `.next` lock
conflict, or a transport interruption is **not** a production-build verdict.
The escalated build must still use the observable foreground/PTY workflow
above. This prevents a constrained execution environment from being confused
with an application failure.

### Verification plan, not retries

Before running a suite, [check CI coverage](../contributing/team-workflow.md#verify-the-result-and-the-instructions).
Write down which changed risk it proves and choose the
smallest appropriate layer from [Which layer should I add a test at?](#which-layer-should-i-add-a-test-at).
For local gaps, run cheap static and unit checks first. While the stand starts,
a focused component test can cover a missing form check. Before accepting
the change, verify the affected interaction in a running app. Use the Watch
stand if it already serves the changed version. For gaps that require Docker
or a full browser, run the check once per unchanged review iteration, after
the changes it covers are settled. A passing result remains valid until that
behavior changes. Run required final delivery and CI checks at their usual stage.

If setup fails, keep the first error. Tell the owner which step failed and which
product behavior the run never reached. For example, if account preparation
fails, inspect its output and verify that step on its own when possible.
Before repeating the full check, report what changed and what evidence shows
the prerequisite is ready. If the cause remains unknown, continue the narrow
diagnosis. Follow [observable long-running checks](#observable-long-running-checks)
when the terminal connection breaks or cleanup is still running.

## Commands

| Command                                 | What it runs                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------ |
| `pnpm --filter web test`                | Unit + component + integration tests (watch mode)                                    |
| `pnpm --filter web test:run`            | Same, single run                                                                     |
| `pnpm --filter web test:coverage`       | Unit-project run with a V8 coverage report (informational, no gate)                  |
| `pnpm --filter web test:integration`    | Testcontainers-backed real-Redis tests (needs Docker)                                |
| `pnpm --filter web storybook`           | Storybook component workshop dev server (`http://localhost:6006`)                    |
| `pnpm --filter web build-storybook`     | Static Storybook build — compile/broken-story smoke                                  |
| `pnpm --filter web test:storybook`      | Storybook interaction + accessibility gate (browser-mode Vitest/Playwright Chromium) |
| `pnpm --filter web test:e2e`            | Playwright mocked + server-mocked lanes (auto-starts `next dev`)                     |
| `pnpm --filter web test:e2e:real-stack` | Playwright real-stack lane — managed isolated Docker startup and cleanup             |
| `pnpm test:console-session-e2e`         | Isolated Compose + Playwright console HTTPS/cookie/Redis audience lane               |

On a clean checkout, run `pnpm --filter @amcore/shared build` before the
direct web coverage command so Vitest can resolve the shared package. The
coverage run prints a summary of statements, branches, functions and lines;
open `apps/web/coverage/index.html` for file-level detail or read
`apps/web/coverage/coverage-final.json` with a tool. These reports are
informational: no percentage threshold determines whether the command passes.

The Playwright commands above prepare their own isolated runtime; see
[local stands](../operations/local-stands.md) for prerequisites and lifecycle.

## Credential containment regression

`e2e/real-stack/credential-containment.spec.ts` runs in the normal real-stack
lane and CI. It needs no local harness files and has no skip for unavailable
infrastructure: configuration or connection errors fail the test. It covers
safe UI register/login, JWT-route denial, method ownership, raw path variants,
internal refresh and direct API organization switching.

The managed runner seeds its own fresh test database before organization creation.
Production migrations remain seed-free. Run a scoped check with:

```bash
pnpm stand e2e --lane real-stack -- credential-containment.spec.ts
```

Web/API/SQL/Redis helpers derive one admitted target from the active run manifest;
there are no independent endpoint overrides. See
[local stands](../operations/local-stands.md) for lifetime and transport.

## Which layer should I add a test at?

- Pure logic, a component with mocked collaborators → **unit/component**.
- A hook/Route Handler's request shape (URL, params, headers, error
  handling) matters and a `vi.mock` wouldn't actually check it →
  **integration** (`msw/node`).
- A behavior only exists client-side, doesn't need a real session, and
  doesn't cross a server-side data read → **mocked E2E lane**
  (`page.route()`, or the `testProxy`/MSW fixture if the boundary is
  server-side).
- Match session-related tests to the changed boundary: use real Redis integration
  for vault/Lua/CAS behavior; use an actual Next request for per-request context;
  retain real-stack browser tests for assembled auth, BFF, cookies and navigation.
  A mocked session cannot prove authorization. Pure decisions over supplied data
  can use units; they do not replace a real wiring witness. The narrow
  `render(await Page())` exception above proves only flattened conditional rendering.
- Adding or touching a page/component with visible copy or a popup →
  add or extend an axe scan on the E2E layer that already visits it.
- Adding or changing a `shared/ui` primitive's variant/state, or a
  feature-flow's reference composition → add or extend a **Storybook
  story** ([Storybook](./storybook.md)). Full pages, auth/BFF/session
  flows and request-scoped authorization retain their real request/browser
  witnesses above — Storybook's own React Server Component support is
  experimental and deliberately not enabled here.

## Interactive data ownership

For the [interactive-page pattern](./api-consumption.md#data-ownership-for-interactive-pages),
test the observable contract rather than a custom loader's implementation:

- Render real server envelopes and the actual form. Keep Query clients request-local
  and keys scoped to session, organization and inputs. Cover changed identity and return navigation.
- Mount two observers of one resource. Detaching one must preserve its peer;
  cancelled late responses must not publish into another identity.
- Distinguish background data retention from permission to submit. A known refusal
  must block the next command and survive cancellation/remount. Check this before
  waiting for a React render; Query observer notifications are deferred by default.
- Use `waitFor` for settled UI. With fake timers, advance the notification task
  after settling the request/deadline. Do not replace the production Query scheduler
  with a synchronous test scheduler or treat a resolved fetch as a completed render.
- Exercise cancelled explicit review, dirty selection, version conflicts and fresh
  confirmation. A failed follow-up read must preserve acknowledged write success.
  Check receipt recovery without replaying an acknowledged command.
- Cover active and inactive dependencies, legacy disabled observers, cooldowns and
  actor-affecting role writes. Verify both existing and migrated consumers of shared hooks.
- Retain one QueryClient across list -> detail write -> list. Check that inactive
  data becomes stale after rename/delete and another session stays untouched.
  Reject or abort authority refresh after a successful write: dependencies must
  already be invalidated, and the write must remain acknowledged without replay.
  Cover an observer resuming during authority recovery and cancellation of its read.
- In a production browser, distinguish visible server content from the first enabled
  control's real effect. Click once and assert the opened form; repeated clicks can
  conceal missing handlers. Scan the loaded form using `expectNoAxeViolations()`.

Performance comparisons use matched fixtures and settings, alternate control and
candidate, and separate content visibility, successful interaction and loaded form
data. Browser-only throttling does not measure total backend work. Preserve failed
samples and report Lighthouse results separately from interaction timing.

## See also

- [Architecture & conventions](./architecture-and-conventions.md) — FSD
  layers, route thinness, and the BFF Route Handler layer these tests
  exercise.
- [Browser security headers and CSP](./browser-security-and-csp.md) — the
  policy the "CSP and security headers" section above tests.
- [API consumption](./api-consumption.md) — the hooks the integration
  layer's contract tests target.
- [Storybook](./storybook.md) — component-isolation states and their accessibility gate.
- [Route bundle budgets](./bundle-budget.md) — the CI check that limits each
  page's first-load JavaScript, run after every web build.

Invited-registration browser scenarios share one IP in the serial managed real-stack
lane. Their fixture resets only `ratelimit:v1:invite-register-ip:*` and the matching
`InvitationPublicController.register` global IP bucket through lease-checked Redis
commands before each scenario. The global bucket uses the guard’s existing SHA-256
controller/handler/IP identity. Per-email and other budgets
remain intact; production limits are unchanged. Rate-limit enforcement is checked
separately in API tests. This fixture cannot run against an owner preview.

### Public-auth server mocks must prove handler use

Tests using `e2e/shared/auth-test.ts` install per-test signup-policy and explicit empty
OAuth-provider handlers. OAuth visibility tests replace the provider default explicitly.
Handler counters prove that the server requested each auth dependency. A hidden Google
button alone proves nothing: the application returns an empty list after provider-fetch errors.
The fixture rejects unexpected upstream/browser traffic and fails teardown when it occurs.
Auth-page scenarios require provider and signup-policy handler hits. New auth scenarios must
use this fixture and preserve those checks. Reset-password scenarios need no invented auth hits.

When changing this boundary, omit the provider handler in an explicit-empty scenario,
run that whole test command with retries disabled, and require a missing-handler failure.
Restore the handler and verify success. Repeat the signup-policy absence check. Preserve
the negative result separately; startup errors are not missing-handler evidence.

The support-mail journey has two isolated recipient-completion profiles:
`support-mail-path` and `support-mail-host` in the product-admin real-stack lane.
Both run `console-support-mail.spec.ts` against actual rendered fake-recipient
mail in the internal collector. The source-copy transport retains its final
admission callback; the original Resend SDK has a separate contract test.
See [commands and artifact restrictions](../operations/local-stands.md#support-mail-recipient-completion).
The mock `support-mail` preview cannot prove recipient completion.
