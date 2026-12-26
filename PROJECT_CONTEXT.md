# Project Context

This tracked file identifies the intent of this checkout. Agents and contributors
must read it before deciding whether they are changing AMCore itself or building a
separate product from the starter.

## Identity

- **Mode:** `upstream-starter`
- **Product:** AMCore
- **Purpose:** Continue development of AMCore and its reusable, production-oriented NestJS API starter.
- **Canonical upstream:** https://github.com/alex-morozov84/AMCore
- **Upstream sync policy:** N/A — this checkout is the canonical upstream.
- **Workflow mode:** `strict` (protected `main`, PR-only, squash-only, required CI).
- **Public workflow:** See `AGENTS.md` and `CONTRIBUTING.md`.
- **Current maintainer status:** In confirmed AMCore maintainer context, if `ai/` exists, read `ai/STATUS.md`.
- **theme_persistence:** local-storage
- **initialized_from_amcore_version:** N/A — this checkout is AMCore itself.

One field per line, machine-editable by `pnpm init:product` — do not fold multiple
fields back into a single prose bullet.

## Mode Contract

`upstream-starter` means this checkout identifies itself as AMCore:

- contribute reusable starter improvements and AMCore product features;
- preserve AMCore's public contracts, documentation, and release history;
- follow the `strict` workflow mode described in `AGENTS.md` and `CONTRIBUTING.md`.

A product fork is not fully initialized while this file still says
`upstream-starter`. Before product-specific work, change the mode to
`downstream-product` and replace the identity fields with the fork's real context.

For `downstream-product`, record at minimum:

- product name and purpose;
- original AMCore upstream URL;
- whether and how upstream changes will be synchronized;
- workflow mode: `strict`, `flexible`, or `custom`;
- where the product roadmap, current status, and product-specific decisions live;
- the build fields below (`theme_persistence`, `initialized_from_amcore_version`).
  `theme_persistence` describes the build you ship; keep it true to it.

Do not infer mode from directory names, package names, git remotes, or the presence
of GitHub settings. The owner of a downstream product must declare the mode here.

## Team process

[Connect your agent instructions](docs/amcore.md) separately from the team process and Git workflow.

In a product, `Team process` selects the rules for planning, implementation,
checks and review. Use `amcore` for the [included process](docs/contributing/team-workflow.md),
or `file:` followed by a tracked Markdown path inside this repository, for
example `file:docs/team/Our process.md`. An absent field uses AMCore's process.
If the selected file is missing, clarify the source before work that depends
on it. A custom Git `Workflow reference` still governs Git delivery separately.

Use the [wizard or edit the field directly](docs/frontend/brand-theme-and-tokens.md#choose-or-change-team-process).
Record the team's queue location here when available. For a Git queue record
its branch and path, for example `team/task-register:team/tasks/README.md`.
Existing trackers keep their own identifiers.

## Screen design in a product

[Choose how to design screens](docs/frontend/ui-design.md) in the wizard or
add one `UI design` field under Identity. An absent field defers the choice.
Keep the field and the product's DESIGN.md through updates.

## Build Settings

Which locales the build serves and how the Operations Console is served are **settings
files**, not fields here. They are read by the code, so editing them changes the build
after a rebuild:

| Setting                                                                  | File                                            | Guide                                                                              |
| ------------------------------------------------------------------------ | ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| Served locales and the default locale                                    | `packages/shared/src/config/locales.json`       | [Locale settings](docs/frontend/i18n-and-errors.md#task-choose-the-served-locales) |
| Operations Console mode (`disabled`, `path`, `host`) and its URL segment | `packages/shared/src/config/admin-console.json` | [Console settings](docs/operations-console/configuration.md#topology)              |
| Product administration placement                                         | `packages/shared/src/config/product-admin.json` | [Product administration](docs/product-admin/placement-and-sessions.md)             |

Set [product access](docs/product-admin/placement-and-sessions.md#set-product-access) in `packages/shared/src/config/product-access.json` and `apps/api/src/product/staff-admission.ts`.

Theme availability is set in `apps/web/src/shared/lib/theme-availability.ts`.
When both themes are available, `DEFAULT_THEME_SETTING` in `theme.ts` controls the
first visit. Automatic GitHub checks follow `ci/product.json`.

Storybook is part of every project, and the route-progress bar follows the
`ROUTE_PROGRESS_ENABLED` source flag in
`apps/web/src/shared/lib/route-progress/route-progress-flag.ts` (see
`docs/frontend/route-progress.md`).

Two fields in this file describe the product's choices:

- **`theme_persistence`:** `local-storage` (AMCore's default) or `cookie-ssr` (an
  advanced, opt-in downstream variant — see `docs/frontend/brand-theme-and-tokens.md`
  → _Cookie-backed SSR theme (advanced variant)_). This field records the product's
  choice; it does not imply a second live theme implementation ships in the starter.
- **`initialized_from_amcore_version`:** the AMCore tag or commit the fork was
  initialized from, e.g. `v0.4.0`. It gives later work and upstream-sync decisions the
  fork's starting baseline.

`pnpm init:product` writes product identity, workflow, the initialization baseline and selected build settings.
Product administration placement and custom host changes follow their placement guide.

## Workflow Modes

- `strict` — protected `main`, PR-only changes, squash-only merges, required CI,
  and immutable release tags. This is AMCore upstream's mode and is supported by
  `scripts/setup-repo-security.sh`. Downstream products that merge AMCore releases
  use the [strict update profile](docs/operations/updating-a-fork.md#prepare-every-clone-including-an-agent-clone)
  with `--fork-updates`: source-update PRs use merge commits, ordinary feature PRs may squash.
- `flexible` — a downstream product may relax branch protection, merge method, or
  local delivery rules while the team is moving quickly. Document the chosen
  rules in this file or the product's contributor guide.
- `custom` — a downstream product owns a different workflow. Link the product's
  authoritative workflow documentation from this file.
