---
name: amcore-fork-update
description: Create a product from an AMCore release or merge a newer AMCore release into an existing product. Use in AMCore downstream products and their agent clones for repository choice, initialization, release updates, conflicts, migrations and recovery. Excludes ordinary feature work inside AMCore itself.
---

# AMCore product creation and updates

The [fork update guide](../../../docs/operations/updating-a-fork.md) is the contract.
This skill orders its steps and lists where an agent must stop. It adds no rule.
When this file and the guide disagree, follow the guide and report the difference.

## Before any action

1. Read `PROJECT_CONTEXT.md`. For an update, it must say `downstream-product`;
   stop if a product still says `upstream-starter`. A new product changes it only
   during initialization below.
2. For a new product, use the guide to find the latest supported release. For an update, use the selected release.
   Verify the exact tag and commit SHA against the published release notes.
3. Confirm the owner's permission for each outward action: repository creation,
   push, PR, merge, settings and network CLI access. A request to update is not
   permission to publish.

## Create a product

During setup offer to [connect custom agent instructions](../../../docs/amcore.md) separately if needed.

Offer [product setup in chat](../../../docs/frontend/brand-theme-and-tokens.md#configure-a-product-with-an-agent)
when the user asks to create a product. Retain the initial request while the
wizard collects identity, team process, Git delivery and CI choices. Follow the fork guide for
first delivery and the chat setup instructions for approval of local writes.

Follow these guide sections in order:

1. [Choose the repository and protection mode](../../../docs/operations/updating-a-fork.md#choose-the-repository-and-protection-mode):
   an open product may use a GitHub Fork; a product that may become closed uses an
   independent copy. A private product without the security features uses `flexible`.
2. [Initialize once, from the supported source tag](../../../docs/operations/updating-a-fork.md#initialize-once-from-the-supported-source-tag):
   verify the tag and full SHA. Before initializing, [discuss who gets access](../../../docs/product-admin/adoption.md#choose-a-recipe)
   or record what the owner wants to defer. Initialize before any product commit, check
   `initialized_from_amcore_version`, then deliver. Hand off the remaining
   [team access checks](../../../docs/product-admin/adoption.md#set-up-and-verify-team-access).
3. [Prepare every clone](../../../docs/operations/updating-a-fork.md#prepare-every-clone-including-an-agent-clone),
   including your own agent clone.

## Update a product

In the first update assessment, [check the active instructions](../../../docs/amcore.md#when-updating).
If missing, offer the team a separate choice to connect this product's checks
and permitted previews. Name the source or ask who owns the template.
This advice needs no write access and remains useful if integration must stop.
After merging and regenerating instructions, verify team choices and report changes.

1. Prepare the clone as above. Then follow
   [Update to a selected release](../../../docs/operations/updating-a-fork.md#update-to-a-selected-release)
   step by step. Read every intervening release note first.
   Before merging, read the guide and this skill at the verified target commit.
   Keep the product’s team rules. Verify the assigned branch and record the three access decisions from the original product.
   Start the [local comparison](../../../docs/operations/updating-a-fork.md#check-for-losses-during-an-update) before merging when the release provides it. Check clean paths too.
   Verify [product access](../../../docs/product-admin/placement-and-sessions.md#set-product-access) against the original requirements even if the implementation and expected modes agree.
   [Compare product registrations](../../../docs/operations/updating-a-fork.md#preserve-product-registrations) with the pre-update commit even after a clean merge.
2. Resolve conflicts with [the conflict table](../../../docs/operations/updating-a-fork.md#resolve-common-conflicts).
   Preserve the product’s team process, queue references, [UI design choice](../../../docs/frontend/ui-design.md) and DESIGN.md. Never take a whole
   side for identity, permission, data or the lockfile.
3. For any migration change, follow
   [Preserve database history](../../../docs/operations/updating-a-fork.md#preserve-database-history-and-rehearse-data-changes)
   on disposable databases before rollout.
4. [Check the installation and keep focused API evidence](../../../docs/operations/fork-update-checks.md) for the exact tree.
   Check the resolved tree before building. Keep hooks enabled. Follow the
   [verification plan in steps 4 and 5](../../../docs/operations/updating-a-fork.md#update-to-a-selected-release).
   Complete the [Review checklist](../../../docs/operations/updating-a-fork.md#check-for-losses-during-an-update)
   for the exact tree. Report the reviewed count, open items and test execution results.
   Repeat affected local checks if the committed tree differs.
5. Deliver through a product PR with a **merge commit**, then prove ancestry.
   Deployment is a separate operation.

For a failed step, a partial security fix or an accidental squash, use
[Abort, recover, or take a partial fix](../../../docs/operations/updating-a-fork.md#abort-recover-or-take-a-partial-fix).

A failed required check blocks acceptance. Keep the first failure and follow the
[recovery rules](../../../docs/operations/updating-a-fork.md#abort-recover-or-take-a-partial-fix).
Within your authority, fix an established integration error, repeat affected checks
and continue safe independent work. Respect stricter team escalation rules.

## Stop and ask the owner

Stop, keep the current state and report when any of these happens:

- histories are unrelated, or a tag moved or does not match its recorded SHA;
- a remote, the CLI default repository or the PR base points to the wrong repository;
- a conflict touches security, permissions, identity or data and the right side is unclear;
- a migration fails, Prisma reports drift, or a tool proposes a reset;
- a required check is missing, skipped or remains unresolved, or a GitHub feature is unavailable;
- requirements must change, authority is missing or a dangerous action has an unknown outcome;
- the rollback plan or the data backup is unknown.

Do not use squash, rebase, `--allow-unrelated-histories`, a forced tag update,
`--tags`/`--mirror` pushes, GitHub **Sync fork**, `migrate resolve` as a shortcut,
or `git merge -s ours` as a conflict shortcut. Do not disable hooks or checks.

## Report

State the source tag and peeled SHA, the product merge SHA, each conflict and how
it was resolved, the checks run with their results, the database steps, and every
open limit. A green `Test` in a product does not prove the full new-module path;
say which product access tests cover new modules.

All links are relative to this skill directory; the repository is three levels up.
