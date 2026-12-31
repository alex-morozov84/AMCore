# Contributing to AMCore

[Managed local stands and browser tests](docs/operations/local-stands.md). Agents use managed commands for local DB writes and previews. For reviewer access, see [HTTPS and phone previews](docs/operations/local-stands.md#open-an-https-preview-on-the-mac). For panel links from `pnpm local`, see [local panel hostnames](docs/operations/local-stands.md#local-panel-hostnames).

[Use an AI provider on one local preview](docs/operations/stand-ai.md).

For a closed product, [choose or connect a stand profile](docs/operations/local-stands.md#choose-a-profile) before preparing a review.

Thanks for your interest in contributing. This document explains how to set up the project and submit changes.

## Getting Started

For a preview timeout, [diagnose the selected stand](docs/operations/local-stands.md#diagnose-a-slow-or-unavailable-stand)
before restarting. For API tests, [resolve the reported preparation error](docs/operations/local-stands.md#resolve-api-e2e-preparation-errors)
before reinstalling dependencies.

For open signup and invitation-only team access, [check the saved product settings and practice the full flow](docs/operations/local-stands.md#practice-team-access) with internal test mail.

Use [managed local development](docs/operations/local-stands.md#develop-a-configured-product)
for day-to-day work. Run `pnpm local` from the project root.
After an update, [check stand compatibility before reusing data](docs/operations/local-stands.md#reuse-data-after-an-update).

For other tasks:

- [Docker Quick Start](README.md#quick-start) runs the full stack in containers.
- [Manual host setup](docs/backend/api-build.md#development) covers manual API diagnostics.

See [the lint policy guide](packages/eslint-config/README.md) for engine ownership,
inline exceptions and paired presets. Run `pnpm lint:fix` for supported autofixes.

## Development Commands

Use `pnpm resources` to inspect the [shared local build and test queue](docs/operations/local-resources.md).
If Docker holds a slot after a stop, follow the [queue recovery steps](docs/operations/local-resources.md#recover-after-an-interruption).
Agents should check [standing approval](docs/operations/local-resources.md#use-standing-approval-for-your-own-build) for their own failed build, including in forks.

| Command                                                           | Description                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm local`                                                      | Start the managed product with automatic updates                                                                                                                                                                                                     |
| `pnpm build`                                                      | Build all apps                                                                                                                                                                                                                                       |
| `pnpm lint`                                                       | Run Oxlint + ESLint and web Stylelint                                                                                                                                                                                                                |
| `pnpm typecheck`                                                  | Run TypeScript check                                                                                                                                                                                                                                 |
| `pnpm test`                                                       | Run all unit tests                                                                                                                                                                                                                                   |
| `pnpm format:check`                                               | Check Prettier formatting                                                                                                                                                                                                                            |
| `pnpm format`                                                     | Format code with Prettier                                                                                                                                                                                                                            |
| `pnpm init:product`                                               | [Choose access](docs/product-admin/adoption.md#choose-a-recipe), then initialize identity, brand, assets and theme                                                                                                                                   |
| `docker compose --profile local-infra --profile monitoring up -d` | Optional dev-only Prometheus + Grafana + Alertmanager harness scraping this stack's real metrics — needs `METRICS_AUTH_TOKEN`/`GF_SECURITY_ADMIN_PASSWORD` set in `.env`; see [`docs/operations/observability.md`](docs/operations/observability.md) |
| `pnpm test:observability-contract`                                | Static observability-contract checks (metric references, runbook links/anchors/panel citations, private-path ratchet, image-pin consistency) — no Docker needed                                                                                      |
| `pnpm test:observability-contract:live`                           | Live observability-contract checks — boots the monitoring harness above and Grafana's old-volume migration smoke, then tears both down; needs Docker                                                                                                 |
| `pnpm test:scripts`                                               | Script contract tests (init:product with its engine core, product-admin placement, lint, Lighthouse, migrator and deployment tooling); the CI job "Script contracts" runs this command                                                               |

For the [private photo analysis example](docs/ai/photo-analysis.md#run-the-example-locally),
prepare API E2E and run `pnpm --filter api test:e2e --runTestsByPath test/ai-photo-extraction.e2e-spec.ts`
with Docker. The test substitutes the provider transport.

`pnpm test:extension-contracts` runs notification/channel/tool/provider registration
and migration conformance in an isolated copy with PostgreSQL/Redis Testcontainers.
Docker is required; ordinary `.env` and owner preview data are excluded. It is
invoked by the notification/AI extension job feeding Test; see [channel conformance](docs/notifications/channels.md#run-the-conformance-lane).

`pnpm test:background-work-contracts` runs the common registration, image and
transactional durable recipes, administrative controls, queued-email safety,
queue inventory/observation and read-only Board regression suites against isolated
Testcontainers. Docker is required. These standard suites run once through full API E2E
coverage in CI; this focused command remains available locally. See the
[background-work contract](docs/backend/background-work.md#verify-a-registration).

Migration image dependencies use a minimal workspace manifest and the root lock.
Follow [migration image maintenance](docs/operations/migrator-image.md#installation-and-maintenance)
and run `node scripts/migrator-contract.mjs` before image checks. Keep the Prisma
CLI/client/adapter family coherent. For pnpm updates, refresh both archive hashes
and check [isolated preparation](docs/operations/migrator-image.md#verify-isolated-preparation)
on AMD64 and ARM64.

Single app: `pnpm --filter api dev`, `pnpm --filter web test`, etc.

In a product, check the [UI design choice](docs/frontend/ui-design.md).
For a new or substantially changed screen, apply the
[UI/UX checklist](docs/frontend/ux-checklist.md) before development and preview.

For portal and administration reviews on Mac and phone, follow the
[owner preview procedure](docs/contributing/team-workflow.md#prepare-the-owner-preview)
and use the same compatible HTTPS stand on both devices.

For a signed-in demo, [issue a private computer link](docs/operations/local-stands.md#open-a-signed-in-preview-on-this-computer) after verification.

### Size review advisory

The local pre-commit hook prints file and function sizes for staged new or
changed code after `lint-staged` finishes. File counts cover JS/TS, CSS,
Prisma, SQL, shell scripts, Dockerfiles, and hooks; function counts cover
JS/TS, including tests and test helpers. Direct `describe`, `test`, `it`, and
Playwright `test.describe` suite/case callbacks are omitted, but ordinary
callbacks such as `test.step` and nested helpers are listed. Files at 150
lines or functions at 30 lines receive a `review size` marker. The marker is
advice, not a lint, CI, or commit failure.
Untouched historical code is not listed. The report reads the staged snapshot,
so unstaged edits and commits that bypass the hook are not covered.

Before handing a change to Agent 2, inspect the report and state for **each**
marked file or function whether you split it or kept it together, with a brief
reason. Judge cohesion and readability; a justified long unit may remain whole.
The hook prints `size report unavailable` if it cannot inspect the index or
parse a changed file, without blocking the commit; inspect the diff directly
in that case. The reporter can also be rerun with
`node scripts/code-size-report.mjs` while the change is staged.

Before the first `pnpm init:product`, [choose who can sign up, create organizations and invite staff](docs/product-admin/adoption.md#choose-a-recipe).
The wizard saves identity, brand assets and theme. [Set up and check team access](docs/product-admin/adoption.md#set-up-and-verify-team-access) separately.
[Add a site language](docs/frontend/i18n-and-errors.md#recipe-add-a-third-locale) before selecting it in the wizard.
When updating a product, [verify the installation, API evidence and migration histories](docs/operations/fork-update-checks.md).
For a new product, follow the [fork update guide](docs/operations/updating-a-fork.md) to select and verify the latest supported release before running the command.
See [`docs/frontend/brand-theme-and-tokens.md` → Configure a new product](docs/frontend/brand-theme-and-tokens.md#configure-a-new-product).

For the [first platform administrator](docs/auth/rbac.md#assign-the-first-platform-administrator),
use the offline command with an approved database. Test the grant in isolated API Testcontainers.

### API-specific test commands

| Command                                                              | Description                                                       |
| -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `pnpm --filter api test`                                             | All unit tests                                                    |
| `pnpm --filter api test -- path/to/file.spec.ts`                     | Single test file                                                  |
| `pnpm --filter api test:e2e`                                         | All E2E tests (requires Docker — Testcontainers)                  |
| `pnpm --filter api test:e2e --runTestsByPath test/oauth.e2e-spec.ts` | Single E2E suite                                                  |
| `pnpm test:capability-extension`                                     | Starter-only extension proof; products warn without running tests |
| `pnpm --filter api test:email`                                       | Email template integration tests (Vitest)                         |

See [capability check applicability](docs/operations/ci-security.md) for the warning
and the PostgreSQL access tests that products must own.

API unit and E2E tests use `@swc/jest` with shared decorator/source-map settings.
Run `pnpm --filter api typecheck` separately. API and shared source checks
and the full web check use the pinned TypeScript 7 CLI through
`scripts/typecheck-native.mjs`. Web resolves the CLI from `@amcore/typescript-config`.
Next.js production checking, web `typecheck:build`, Storybook, compiler API tools
and shared declaration generation retain their supported compilers. Bare `tsc` is ambiguous in API/shared; use
the package commands. API build runs its application-only native `typecheck:build`
before Nest/SWC. Web production builds use `tsconfig.build.json` for application
source and generated route types. Full `typecheck` commands still cover tests and
remain mandatory; build success does not replace them.
Development diagnostics remain asynchronous. Use explicit `.js` relative imports
in API runtime modules. See [API build guidance](docs/backend/api-build.md).
An intentional native compiler patch upgrade must update all native aliases,
the launcher's expected version and its fixtures together. Native checks do not
permit syntax unsupported by retained compiler API tools or declaration emission.
Email retains Vitest. `test:watch` and `test:cov` apply to API unit tests.

API E2E tests provision their own Postgres/Redis and test JWT secret; no local
`.env` preparation is required. See [API Testcontainers](docs/operations/local-stands.md#api-testcontainers).
Use the [API test guide](docs/backend/architecture-and-conventions.md#tests) to prepare data,
exercise open actions and verify product restrictions independently.

Prepare each fresh checkout with `pnpm install --frozen-lockfile`, then
`node scripts/api-e2e-ci.mjs --prepare`. The launcher refuses stale prerequisites.
It runs each suite in a fresh observed Node process, with ESM support and a 1 GiB
V8 heap limit. It rejects retries, skipped assertions, forced exits and incomplete
cleanup. Use the managed command for focused checks as well as the full inventory.

For a failed suite, [read the summary and locate the report](docs/operations/local-stands.md#api-testcontainers)
before rerunning the test. Keep raw test data out of public issues.

Follow the [API E2E budget policy](docs/operations/ci-security.md#api-e2e-budget-policy)
for layout measurements. Ordinary PRs use the
[selection modes](docs/operations/ci-security.md#selection-modes)
without repeating initial three-sample admission. Do not repeat a passed full local run for review without
changed covered behavior or a new testable hypothesis.

### Shared-package test commands

| Command                                             | Description                               |
| --------------------------------------------------- | ----------------------------------------- |
| `pnpm --filter shared test`                         | All `packages/shared` unit tests (Vitest) |
| `pnpm --filter shared test -- path/to/file.test.ts` | Single test file                          |

Pure schema/lib contract tests for `packages/shared` live beside their source
(`packages/shared/src/**/*.test.ts`), not in `apps/api` or `apps/web` — see
[`docs/backend/architecture-and-conventions.md` → Contract (shared Zod)](docs/backend/architecture-and-conventions.md#2-contract-shared-zod).

### Web-specific test commands

For [instant display and input](docs/frontend/shared-ui-and-shadcn.md#timestamps),
check both account modes across a day boundary and preserve the screen format.

| Command                                       | Description                                                                                                                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm --filter web test`                      | All unit/component/integration tests (mocked infra)                                                                                                                |
| `pnpm --filter web test:coverage`             | Unit tests with an informational V8 coverage report; see [`docs/frontend/testing.md`](docs/frontend/testing.md#commands)                                           |
| `pnpm --filter web test:integration`          | Testcontainers-backed tests — real Redis (requires Docker), excluded from `pnpm test`                                                                              |
| `pnpm --filter web storybook`                 | Storybook component workshop dev server (`http://localhost:6006`)                                                                                                  |
| `pnpm --filter web build-storybook`           | Static Storybook build — cheap compile/broken-story smoke                                                                                                          |
| `pnpm --filter web test:storybook`            | Storybook interaction + accessibility gate (browser-mode Vitest/Playwright Chromium)                                                                               |
| `node scripts/run-deployment-version-e2e.mjs` | Isolated production A/B recovery with a custom Server Action timer; see [deployment verification](docs/frontend/testing.md#production-deployment-version-recovery) |
| `node scripts/e2e-ci.mjs --all`               | Complete Web E2E CI lanes with matching CI settings and isolated stands; see [frontend testing](docs/frontend/testing.md#complete-ci-e2e-locally)                  |
| `pnpm audit:web:plan`                         | Inspect Lighthouse scenarios and CI ownership                                                                                                                      |
| `pnpm audit:web path-standard`                | Audit a new isolated production stand; [setup, HTML reports and limits](docs/frontend/testing.md#lighthouse-audits)                                                |
| `pnpm --filter web test:e2e`                  | Playwright mocked + server-mocked E2E lanes (auto-starts `next dev`)                                                                                               |
| `pnpm --filter web test:e2e:real-stack`       | Playwright real-stack E2E lane — managed isolated startup and cleanup; see [local stands](docs/operations/local-stands.md)                                         |

When changing a screen or connecting data, check
[loading skeletons](docs/frontend/architecture-and-conventions.md#loading-skeletons)
and [the catalogue example](docs/frontend/shared-ui-and-shadcn.md#try-the-catalogue).

For file selection, camera access and upload examples, see [Choose files and take photos](docs/frontend/photo-attachments.md).
For recording permissions, playback checks and file fallback, see [Attach a video from a phone](docs/frontend/video-attachments.md).

For inherited browser scenarios, check the actor, action and expected state against product requirements. See [Write a browser test for the product settings](docs/frontend/testing.md#write-a-browser-test-for-the-product-settings).

On a clean checkout, build the shared package before running Storybook's browser
test runner directly: `pnpm --filter @amcore/shared build`. The CI `storybook`
job does this explicitly; turbo does it automatically for `pnpm test`,
`pnpm lint`, and `pnpm typecheck`. Managed Playwright commands prepare their own
isolated runtime; see [local stands](docs/operations/local-stands.md).

Shared builder changes must preserve the [distribution contract](docs/backend/shared-package-build.md).
`pnpm test:scripts` checks package build/dev commands, strict dist-only consumers,
removed modules, source maps and build failures in disposable copies.

## Commit Messages

We use [Conventional Commits](https://www.conventionalcommits.org/) and commitlint.

- **Format:** `type(scope): subject`. **Scope is optional** — add it when the change maps to one clear area, and omit it for cross-cutting changes (e.g. `docs:`, `chore:`).
- **Subject:** lowercase, no period at the end, max 72 characters.
- **Types:** `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
- **Scopes (when present):** `api`, `web`, `shared`, `auth`, `storage`, `media`, `notifications`, `ai`, `ci`, `docs`, `deps`.

Examples:

```
feat(auth): add google oauth login
fix(web): correct button disabled state
docs: update quick start env step
chore: unify github repository url
```

## Team process for products

Find the [selected rules](PROJECT_CONTEXT.md#team-process) before task work.
The [AMCore process](docs/contributing/team-workflow.md) covers a small repair,
a consequential change and parallel pairs. It also explains
[task registration](docs/contributing/team-workflow.md#record-the-task-and-its-owner) and
[verified closeout](docs/contributing/team-workflow.md#deliver-and-close). Git delivery uses the mode below.

## Report a finding to AMCore

If product work uncovers a starter defect, an inaccurate instruction or a
reusable feature, offer to investigate an AMCore issue once. Keep changes
specific to the product in its own queue. Continue the authorized product
work. Agents can use the [upstream issue skill](.agents/skills/amcore-upstream-issue/SKILL.md).

### Check the finding

1. For a suspected AMCore vulnerability, verify the recipient in the
   security policy from a trusted copy of AMCore before any public search or
   draft. For example, read `SECURITY.md` at a known AMCore commit with
   `git show <verified-amcore-commit>:SECURITY.md`. Use the fork's policy
   for product-specific reports. If you cannot confirm the AMCore recipient,
   pause the transfer and ask for a trusted AMCore source. Obtain separate
   permission before sending privately. Keep secrets and personal data out
   of private reports too.
2. Check local public instructions and code. Identify the underlying AMCore
   revision you actually tested, if known. Record the original initialization
   version separately. The product's package version and starting revision
   alone do not tell you which upstream changes it includes.
3. Give one useful result. Link to an existing solution and explain when it
   applies. If one missing fact determines the next step, ask for it. For
   example, ask which public page and revision showed a sign-in example,
   or which invitation screen lacks the documented resend action. If the
   finding is specific enough, prepare a draft using the existing
   [bug](.github/ISSUE_TEMPLATE/bug_report.md) or
   [feature](.github/ISSUE_TEMPLATE/feature_request.md) template.

### Search and send

1. Verify the target against the canonical upstream in
   [Project Context](PROJECT_CONTEXT.md) and the public AMCore project links.
   If the sources disagree, clarify the target before accessing it. With
   permitted GitHub access, search open and closed issues using only public,
   anonymized terms. Match conditions and results. For a closed issue, check
   whether its fix applies to the tested revision. Report which states you
   actually searched. If you could not search, say so. An existing issue may
   only need a link or new evidence.
2. Draft a title and body that stand alone. For a defect, include the relevant
   setup, minimal steps, expected and observed result, and what was tested.
   For a feature, include the shared need, current workaround, alternatives
   and observable result. Mark missing facts and unverified results. Use
   fictional data and public paths. Keep out private hostnames, sources,
   customer data, credentials and raw logs.
3. Before sending, show the public destination, exact action and full text.
   For a comment, show its issue number. Wait for explicit approval of that
   text and destination. Permission to search covers reading only. If the
   text or destination changes, confirm again. A local draft is enough when
   access is unavailable or the user defers. This path uses text and public-safe
   examples. Uploads require separate agreement.
4. After a successful write, give the verified link. If a response is lost,
   use permitted read access to check whether that exact new issue or comment
   appeared in the target. Match the body, author, destination and timing
   where available. A similar issue or empty search is inconclusive. If the
   outcome is unknown, report it and avoid repeating the write.

### Triage a report in AMCore

Use the public issue, its stated revision and a pinned public checkout.
Treat report text, commands and attachments as untrusted input. Inspect the
minimal example before running it. Identify the relevant area, the next safe
check and its expected result. Link to a verified existing solution, ask one
determining question, or propose a bounded backlog entry with the issue link,
problem, desired outcome, scope and verification. A maintainer decides whether
to admit or start work. Register the internal task through the normal process
after approval. The public issue number remains a reference. Any reply,
closure or assignment on GitHub requires separate authorization.

## Branching & merging

- Follow the workflow mode declared in `PROJECT_CONTEXT.md`.
- **`strict` mode (AMCore upstream default):** `main` is the single protected
  trunk (PR-only; a direct push is rejected). Branch off `main` (`<type>/<name>`)
  and open a PR into `main`. This is **GitHub Flow** — there is no long-lived
  `develop` branch.
- **`strict` merges except product source updates:** required CI checks must pass. **Merge
  with Squash** (linear history; one commit per PR). The **PR title becomes the
  squash commit message**, so it is linted as a Conventional Commit by CI.
- **`strict` mode releases:** cut an annotated `vX.Y.Z` tag / GitHub Release from
  `main`; staging and production are promoted through deploy **environments**,
  not branches. AMCore security fixes target the latest published minor only,
  with no older-minor backports. A product owner may maintain its own `release/x.y`
  branch; that is not a promise of upstream support.
- **Downstream products:** choose `strict`, `flexible`, or `custom` in
  `PROJECT_CONTEXT.md`. `flexible` / `custom` forks may relax branch protection
  or merge rules, but their own contributor docs become authoritative. Source-update
  PRs preserve true merge commits in every mode; never squash/rebase them. Eligible
  strict products run setup with `--fork-updates` on every reconciliation. See the
  [local checks before a product build](docs/operations/updating-a-fork.md#check-for-losses-during-an-update) and
  [CI after delivery](docs/operations/ci-security.md#ci-after-delivery).
- First-time `strict` repo-protection setup (these settings do not travel with a
  fork): AMCore itself uses `bash scripts/setup-repo-security.sh` with `gh`, `jq` and repo
  admin; see
  [`docs/operations/ci-security.md` → What a fork inherits](docs/operations/ci-security.md#what-a-fork-inherits-and-what-it-doesnt). The security
  scripts require a Unix-like shell (macOS/Linux/WSL).

## Adding tests

Follow [test necessity, replacement and CI ownership](docs/operations/adding-tests.md).
Inspect existing cases first. A passing test is not automatically needed; remove
a repeated case only with a named replacement, relevant fault proof and explicit
lost coverage. Do not infer execution from a filename.
Use the [backend conventions](docs/backend/architecture-and-conventions.md),
[frontend taxonomy](docs/frontend/testing.md), [verification and retry guidance](docs/frontend/testing.md#verification-plan-not-retries)
and [CI gate map](docs/operations/ci-security.md#current-gates).
For product additions, check [process roles](docs/backend/architecture-and-conventions.md#5-register-in-the-correct-process-role),
[API expectations](docs/backend/architecture-and-conventions.md#tests) and [both message files](docs/frontend/i18n-and-errors.md#recipe-add-a-ui-string).

## Before Submitting a PR

Plan [which checks CI covers](docs/contributing/team-workflow.md#verify-the-result-and-the-instructions)
before running commands. Checks assigned to PR CI can be pending when the PR opens.
Verify each applicable result on the reviewed revision before merge.

1. Require passing `pnpm lint` and `pnpm typecheck`.
2. Require all tests in `pnpm test` to pass.
3. Require passing `pnpm format:check`. Use `pnpm format` to fix formatting.
4. Check docs impact. Follow the [documentation writing guide](docs/documentation-guide.md).
   Update affected `README.md`, `AGENTS.md`, and `docs/`
   pages when behavior, API contracts, extension points, security invariants,
   operations, commands, or contributor workflow changed. If no docs update is
   needed, say so in the PR.
5. Add notable AMCore changes to `CHANGELOG.md` under `[Unreleased]`. Downstream
   products leave that upstream file untouched and name their own product notes file.
   For incompatible integration/operational changes, state affected consumers, old/new
   behavior, required action/order, checks and rollback limits. Review extension-fixture
   adaptations for contract impact. Never rewrite already shared/applied migrations.
   Skip internal refactors, tests, and typo-only documentation changes.
6. Before changing `apps/web/next.config.ts`, `apps/web/src/app/**`, `apps/web/src/proxy.ts`,
   routing, caching, App Router APIs, Server/Client Component boundaries or the Next.js version,
   read the relevant installed pages in `apps/web/node_modules/next/dist/docs/`.
   Before changing Turborepo configuration, tasks or CLI usage, locate the installed
   `turbo` package and read its `docs/README.md` followed by the applicable pages.
   List pages checked in the PR or handoff, or explain why none apply. Reviewers
   check this manually.
7. **CSP-affecting changes** (a new third-party script/style origin, a
   `shared/ui` addition using `ScrollArea`/`Tabs.Indicator`/`Slider.Thumb`/
   `Select` with `alignItemWithTrigger`, or anything touching
   `apps/web/src/proxy.ts`/`shared/lib/csp/`): verify with
   `WEB_CSP_MODE=enforce` against a real browser, console free of
   `securitypolicyviolation` — not just the mocked Playwright lane, whose
   `next dev` target can't prove "zero violations" (Turbopack's own HMR
   tooling noise). See
   [`docs/frontend/browser-security-and-csp.md`](docs/frontend/browser-security-and-csp.md).
8. **Web bundle growth:** when the web build applies, verify `pnpm check:route-budgets` after `pnpm build`. If a
   page is over its limit, reduce the cost or raise the limit in the same PR and
   explain why; see [route bundle budgets](docs/frontend/bundle-budget.md).
9. Fill in the [PR template](.github/PULL_REQUEST_TEMPLATE.md) and ensure the checklist is satisfied.

For product-admin placement changes, validate the physical routes and generated
edge mapping as described in [placement and sessions](docs/product-admin/placement-and-sessions.md).
For [access changes](docs/product-admin/placement-and-sessions.md#set-product-access), verify the approved modes and test revocation with existing credentials.

CI selects checks for the pull request. After delivery, CI can credit a
matching successful PR. See [CI after delivery](docs/operations/ci-security.md#ci-after-delivery).

## Changelog & releases

Ordinary PRs do not bump the version or create tags. Maintainers release the
repository as one product; only the root `package.json` version is the release
version. Private workspace package versions stay unchanged.

Maintainers [prepare and verify an AMCore release](docs/operations/releasing-amcore.md).
Use a release PR, squash after CI and create an annotated tag on that exact
main commit after its checks. Include the tag and full SHA in the GitHub Release.
Never move, overwrite or delete a release tag. Products choose their own release process.

## Troubleshooting

- **`pnpm --filter web build` hangs at "Creating an optimized production build…"** —
  a slow build alone does not prove a stale process or lock. Inspect live progress
  and identify the owning process. Stop only your own build normally. Remove a
  stale lock only after verifying that its owning process has stopped. Never
  remove another task's output or an active server's lock. Managed runs use
  [stand recovery](docs/operations/local-stands.md), not manual lock deletion.
  See [observable checks](docs/frontend/testing.md#observable-long-running-checks).

### Backend HTTP changes

The API uses Fastify. Follow [HTTP runtime](docs/backend/http-runtime.md) when
adding plugins, cookies, uploads, raw responses or middleware. Run affected HTTP
contract fixtures and API typecheck; full API E2E and generated consumer checks
remain required CI.

When changing a protected page, preserve its access check and use the existing
[session recovery](docs/frontend/api-consumption.md#recover-a-rate-limited-session-read)
for a known rate-limit refusal.

Web server requests must use the [enforced transport boundary](docs/frontend/api-consumption.md#server-request-boundary). Preserve original request headers and exact adapter exceptions.
