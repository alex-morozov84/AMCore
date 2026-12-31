# Create and update a product from AMCore

Use this guide to keep your product changes while adopting selected AMCore releases.
An **upstream** is the original AMCore repository. Your **product** has its own repository and release policy.
A **merge commit** records both histories, so Git can recognize changes already integrated.

> For a new product, start with the [latest supported AMCore release](https://github.com/alex-morozov84/AMCore/releases/latest).
> Use its release notes to verify the source tag and full commit SHA before initialization.
> Support starts with [v0.12.0](https://github.com/alex-morozov84/AMCore/releases/tag/v0.12.0).
> Older tags, templates, ZIP copies and products generated with the removed scaffolding
> are not supported starting points. Existing forks can [update to a selected release](#update-to-a-selected-release).

Already moved your product? [Check existing team access](../product-admin/adoption.md#check-existing-access)
before changing roles or inviting anyone.

Rehearsal covers only disposable independent-copy scenarios.
The private flexible route and GitHub Fork-specific behavior remain unverified.
Validate your product's migrations and deployment separately; examples do not prove a production upgrade.

```text
Supported AMCore tag -> product update branch -> resolve and validate
                    -> product PR with merge commit -> separate deployment
```

## Choose the repository and protection mode

A fork of public AMCore is public; its visibility cannot independently become private.
If your product may become closed later, start with an independent copy.

| Your intent                                | Create the repository                                                | Result                                                               |
| ------------------------------------------ | -------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Open product                               | Use the GitHub **Fork** button, then clone your Fork                 | Connected to AMCore's public fork network and counter                |
| Closed product, or possible future closure | Clone AMCore, then push the product branch to a new empty repository | Independent copy with full Git history; not counted as a GitHub fork |

Never use a template, ZIP or a history reset for the merge-based path.
Never mirror-push into an existing repository. Each product owns its settings and credentials.

| Repository capabilities                                                          | Mode and setup                                  | Limits                                                                           |
| -------------------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------- |
| Public with the required security features                                       | `strict`; run setup with `--fork-updates`       | Verify live settings and successful required checks                              |
| Eligible private organization with Code Security, Secret Protection and rulesets | Same `strict` profile                           | Verify actual licenses and API state; Pro alone does not supply the full profile |
| Private without all those features                                               | `flexible`; configure available checks manually | Not rehearsed; no guarantee equivalent to the full profile                       |

For flexible private products:

1. Keep merge commits enabled for updates. Keep available tests, Gitleaks, OSV and dependency alerts.
2. Remove unavailable `Analyze` and `Dependency review` from required checks, where configurable.
3. Disable unsupported workflows in GitHub's Actions UI or with `gh workflow disable WORKFLOW -R OWNER/PRODUCT`.
   Use `codeql.yml` or `dependency-review.yml` for `WORKFLOW` only when that feature is unavailable.
   Keep the files; deleting them creates future merge conflicts. Recheck workflow state after updates.
4. Record missing scanning, push protection and enforcement in the product contributor guide.
   Free private repositories lack branch/tag rulesets. Pro/Team can supply rulesets without the security add-ons.
   Require the available checks where supported. Otherwise review and tag discipline depend on your team.
5. Choose [automatic checks](ci-security.md#choose-automatic-checks-for-a-product)
   to manage test coverage and spend. Use the measured example and check your
   account's allowance. Disable a workflow as in step 3 only when its required
   feature is unavailable.

The starter's default checks use English and Russian, with English as the
default and Console on a path. A pre-release update rehearsal also passed
in two test products. One served only English, with product administration
on a path and Console disabled. The other served only Russian, with product
administration and Console on separate hosts. These results cover the
rehearsed commits and settings. Verify your selected release, product settings
and extensions in your own update PR.

An initialized product's **Test capability extension** job prints a warning in its
log and step summary, then succeeds without running the disposable fixture.
Exactly one canonical downstream Mode line in `PROJECT_CONTEXT.md` selects this
behavior. The fixed starter patch cannot follow arbitrary product edits, so this
warning is expected. Keep the job: removing it breaks Script contracts.
Inherited tests still run, but green `Test` no longer proves the complete
new-module extension path on product code. Test your own modules against PostgreSQL;
see the [required access cases](../auth/capability-catalogue.md#extend-a-downstream-product).

Do not run strict setup to bypass a missing license. The combined repository-security request can fail;
setup does not silently downgrade protections. Existing scripts are not proof of live GitHub enforcement.
See [CI security](ci-security.md#strict-security-setup-after-forking).

## Initialize once, from the supported source tag

For custom instructions, offer to [connect the team’s agent](../amcore.md) separately during setup.

Prerequisites: Git, the pinned Node/pnpm toolchain, a clean clone, and the supported release's exact tag and full commit SHA.
Obtain tag/SHA from the AMCore release, inspect its notes, and stop if they disagree with fetched objects.
Use fake/example values only after replacing them with your own repository and the actual supported release.
Creating repositories, pushing code and changing settings require the product owner's permission.

1. Set the remotes. `origin` always means the product; `amcore` always means AMCore.
   For an independent copy, clone AMCore normally, rename `origin` to `amcore`, then add your empty destination as `origin`.
   For a GitHub Fork, clone your Fork and add `amcore`. Inspect `git remote -v`; never overwrite a mismatched remote.

   ```sh
   # Independent copy, inside the new AMCore clone:
   git remote rename origin amcore
   git remote add origin https://github.com/OWNER/PRODUCT.git
   # GitHub Fork instead, inside your Fork clone:
   # git remote add amcore https://github.com/alex-morozov84/AMCore.git
   ```

2. Inspect Fork tags on `origin` with `git ls-remote --tags origin`; record whether source tags were copied.
   Official Fork documentation does not guarantee that behavior. In BOTH Fork outcomes, use `product/v*` for product releases.
   Do not delete source tags on the remote. Independent copies may use their own `v*` tags after step 5.

3. Fetch the chosen tag under its original name **before** initialization, including when a Fork has no tags.
   This keeps the initializer's provenance value exact. The commands contain placeholders, not a real release:

   ```sh
   SOURCE_TAG='vX.Y.Z'
   SOURCE_SHA='REPLACE_WITH_VERIFIED_FULL_COMMIT_SHA'
   git -c remote.amcore.tagOpt=--no-tags fetch amcore "refs/tags/$SOURCE_TAG:refs/tags/$SOURCE_TAG"
   git rev-parse "refs/tags/$SOURCE_TAG"
   git rev-parse "refs/tags/$SOURCE_TAG^{commit}"
   test "$(git rev-parse "refs/tags/$SOURCE_TAG^{commit}")" = "$SOURCE_SHA"
   git switch -c product-start "refs/tags/$SOURCE_TAG"
   git describe --tags --exact-match
   ```

   Stop on any failure, existing mismatched tag, or describe output other than the source tag.
   Record both the tag-object SHA and peeled commit SHA. Never force-update a tag.
   For a Fork, inspect `origin/main`: it must equal the selected source commit for this initial delivery.
   If it already contains later commits, do not rewind it. Use a supported tag matching that head or the independent-copy route.

4. [Choose how people get access](../product-admin/adoption.md#choose-a-recipe) before the first setup.
   Then follow [product initialization](../product-admin/adoption.md#initialize-a-clean-product) to prepare dependencies and run `pnpm init:product`.
   Use the wizard directly or [ask an agent to guide setup in chat](../frontend/brand-theme-and-tokens.md#configure-a-product-with-an-agent).
   Choose the [team process](../frontend/brand-theme-and-tokens.md#choose-or-change-team-process) separately from how the team accepts changes and which automatic checks to run. You can defer the update policy. Follow this guide if you later adopt supported releases.
   Run initialization before any product commit or tag namespacing. Verify `initialized_from_amcore_version` equals `SOURCE_TAG`.
   Preserve that value thereafter; it describes the starting point, not the latest update.
   Resolve verification failures using the [initializer recovery guide](../frontend/brand-theme-and-tokens.md#recover-from-a-failure).
   Confirm the [automatic checks](ci-security.md#choose-automatic-checks-for-a-product) choice in `ci/product.json` before the first push.
   Commit the inspected initialization changes only after the value and checks are correct.

5. **Independent copy only, before creating any product release tags:** list all copied `v*` tags,
   then delete those local refs. Do not reuse this deletion step on an established product.

   ```sh
   git tag --list 'v*'
   # After verifying these are only copied AMCore tags:
   git tag --list 'v*' | while IFS= read -r tag; do git tag -d "$tag" || exit; done
   ```

   Keep non-`v*` source tags local if needed. Fetch upstream release tags into their own namespace using the next section.
   A namespace is a name prefix: `amcore/v1.2.3` cannot collide with product `v1.2.3`.
   Do not use `git describe` as an upstream-version detector after namespacing; compare recorded object/commit SHAs.

6. Deliver initialization to the product, preserving the selected source as an ancestor.
   For an empty independent destination, push the explicit product branch to `main` (`git push origin product-start:main`).
   For a Fork, enable Actions, push `product-start` and open a PR into its matching `main`.
   The first PR uses the starter check mode. The product mode applies after merge.
   Keep this PR limited to initialization. Until the first merge, keep write
   and merge access with the owner and turn off auto-merge.

   1. Wait for ordinary CI to pass on the current PR.
   2. From a separate clean checkout of the supported AMCore release, run
      this command with a GitHub CLI account that can read the Fork:

      ```sh
      node scripts/verify-first-product-pr.mjs OWNER/PRODUCT PR_NUMBER
      ```

   3. Read the current base and head SHAs and compare them with the command output.

      ```sh
      gh pr view PR_NUMBER -R OWNER/PRODUCT --json baseRefOid,headRefOid
      ```

      Click **Merge** only when ordinary CI is green and both SHAs still match.

   If a new commit changes either SHA, wait for CI and repeat the independent
   check. If the command fails or GitHub cannot provide the data it needs, stop
   and leave the PR open. The check does not execute PR code. GitHub can show
   **Merge** before you run it. The owner must confirm the result before using
   the button.

   Configure the selected protection mode and verify required CI before subsequent updates.
   Push only explicitly selected branches or product tags, never `--tags` or `--mirror`.

## Prepare every clone, including an agent clone

Remote configuration and the CLI default repository do not travel with Git commits.
Read `Canonical upstream` and product identity in `PROJECT_CONTEXT.md` before configuring anything.
Stop if the identity is still `upstream-starter` in a product or either remote points elsewhere.

```sh
git remote -v
# Add amcore only if absent, using the verified Canonical upstream URL:
# git remote add amcore https://github.com/alex-morozov84/AMCore.git
git config remote.amcore.tagOpt --no-tags
git fetch amcore 'refs/tags/v*:refs/tags/amcore/v*'
gh repo set-default OWNER/PRODUCT
gh repo set-default --view
```

There is deliberately no `+` in the tag refspec: a moved tag must stop the update.
Fetch output must name the expected upstream; verify tag and peeled commit SHAs against release records.
Apply the repository's approval rules before CLI network access. UI users must also verify the product as the PR base repository.

For eligible strict products, initialize `PROJECT_CONTEXT.md` first, then run:

```sh
bash scripts/setup-repo-security.sh --fork-updates
```

This enables merge and squash, disables rebase, and removes required linear history from the rendered main ruleset.
It also enables [automatic deletion of merged head branches](ci-security.md#strict-security-setup-after-forking).
Other required checks and protections remain. Feature PRs may squash; source-update PRs must preserve merge parents.
The script cannot enforce which method belongs to each PR. Strict products must
pass `--fork-updates` each time. An unflagged command stops before changing
settings. Flexible and custom products manage their own protection. The script
leaves their settings alone. AMCore itself remains squash-only.

For a Fork's `product/v*` releases, add a separately named tag ruleset matching `refs/tags/product/v*`,
with tag update and deletion blocked. The script's existing ruleset covers only `refs/tags/v*`.
Verify both after reruns. Align product release/deployment tag triggers and environment restrictions with the chosen product prefix.
Where rulesets are unavailable, document the absence of server enforcement.
Check live settings and Actions before claiming success. Public Fork schedules start disabled;
confirm Actions enablement and Dependabot state during the first actual run.

## Update to a selected release

In your first assessment, [check the active agent instructions](../amcore.md#when-updating). Even when integration is blocked, offer a missing connection separately and explain which products it would affect. Compare capabilities and verify team choices again after the merge and any regeneration.

1. Verify remotes, CLI default and the product PR target (`origin/main` here).
   Read `CHANGELOG.md` and all intervening release notes. Follow mandatory intermediate steps.
   Check `git status` and `git status --porcelain --untracked-files=all`. Require no operation in progress and an empty second result.
   Set `UPDATE_BRANCH` to your assigned integration branch, never `main` (for example `UPDATE_BRANCH=update/amcore-example`).
   Start on product `main` for a new branch or on the exact branch already assigned to this update.
   Check `git branch --show-current`. Stop on any other branch or a detached HEAD.

   ```sh
   git fetch origin main && P=$(git rev-parse --verify FETCH_HEAD) &&
   test "$(git rev-parse HEAD)" = "$P"
   ```

   Save `P` before fetching tags. Record it for a new task or require the existing task base to match it.
   On any mismatch stop and reconcile with the team. Never reset existing work.
   Record the rollback and data plan before changing source.

2. Fetch upstream tags with the namespaced refspec above. Copy the target tag and full commit SHA from the published release notes. Replace both placeholders below. The example checks the commit SHA before creating the update branch.

   ```sh
   TARGET_TAG='vX.Y.Z'
   TARGET_SHA='<full commit SHA from the release notes>'
   actual_sha=$(git rev-parse --verify "refs/tags/amcore/$TARGET_TAG^{commit}") &&
   { test "$actual_sha" = "$TARGET_SHA" ||
     { echo 'Target tag does not match the release commit SHA.' >&2; false; }; } &&
   git show "refs/tags/amcore/$TARGET_TAG:CHANGELOG.md" &&
   U=$actual_sha &&
   git show "$U:docs/operations/updating-a-fork.md" &&
   git show "$U:.agents/skills/amcore-fork-update/SKILL.md" &&
   git merge-base --all "$P" "$U"
   ```

   Follow the verified release instructions before merging. Read referenced files at the same SHA.
   Keep the product’s approval rules. Review incoming code before running it.
   Require full history (`git rev-parse --is-shallow-repository` must print `false`) and exactly one common ancestor. If it equals `U`, stop here.
   Never use `--allow-unrelated-histories`. Only from `main`, create the assigned branch with `git switch -c "$UPDATE_BRANCH" "$P"`. Reuse an existing assigned branch on `P`.
   For releases shipping `scripts/check-fork-update.mjs`, [prepare the comparison](#check-for-losses-during-an-update) before merging.

   ```sh
   test -n "$UPDATE_BRANCH" && test "$UPDATE_BRANCH" != main &&
   test "$(git branch --show-current)" = "$UPDATE_BRANCH" &&
   test "$(git rev-parse HEAD)" = "$P" &&
   git merge --no-ff --no-commit "$U"
   ```

   Save the unresolved entries before editing with `git ls-files -u -z > "$D/conflicts"` when using the comparison.
   On failure, verify that `MERGE_HEAD` is exactly `U` and there are conflicts. Otherwise stop and diagnose the Git error.

3. Resolve each conflict using the recipes below. Review the complete staged diff, including cleanly merged changes.
   Keep hooks enabled; they run at the commit in step 5.
   During a merge, the pinned `lint-staged` selects added, copied, modified or renamed staged paths that differ from both parents.
   A path taken whole from one parent is not selected, so a merge can select nothing.
   Combined edits, automatic or manual, can be selected and rewritten. A passing hook does not replace full validation.
4. Install dependencies from the merged lockfile before running checks or committing.
   [Check the installation](fork-update-checks.md) immediately. Bind each focused API result to the tested tree.
   If you prepared a comparison, [check the resolved merge](#check-for-losses-during-an-update) before building.
   Plan the [contributor checks](../../CONTRIBUTING.md#before-submitting-a-pr),
   target release checks, product tests and affected deployment/data checks.
   [Assign checks to CI or local verification](../contributing/team-workflow.md#verify-the-result-and-the-instructions).
   Complete local prerequisites and uncovered checks here. Verify product CI results in step 5.
   If a rehearsal ends before publication, report planned CI checks as pending.
   A rehearsal cannot certify delivery. If the product has no CI, follow the same coverage rule.
   If the update adds queue support, [verify the shared queue](local-resources.md#update-a-fork).
   Move custom stand preparation to [product profiles](local-stands.md#connect-a-product-profile).
   Preserve every required use and refusal. Check the original ID and data before retiring old commands.
   Verify product permissions, translations, dependencies and chosen locale/Console/admin placement.
   A successful textual merge does not prove the result works. Rehearse database changes as described below.
5. Save the reviewed index tree, then commit and compare the committed tree with that saved tree:

   ```sh
   BEFORE_TREE="$(git write-tree)" && test "$BEFORE_TREE" = "${R:-$BEFORE_TREE}" &&
   git commit -m 'chore: update amcore' && git diff "$BEFORE_TREE" HEAD
   ```

   If a hook fails, stop here: the merge and your conflict resolution remain in progress.
   Inspect the index and working tree, fix the cause, and repeat this step after the affected checks pass.
   If hooks rewrite files and the commit succeeds, those edits are already in the commit; the staged diff can be empty.
   If the tree differs before or after commit, repeat affected local checks and any [local comparison](#check-for-losses-during-an-update) before pushing.
   Recheck the product target against `P` and the current branch against `UPDATE_BRANCH`.
   Stop if either changed. With approval, push that branch and open the PR in the **product**:

   ```sh
   git push -u origin "$UPDATE_BRANCH"
   gh pr create -R OWNER/PRODUCT --base main --head "$UPDATE_BRANCH"
   ```

   Check the resulting PR URL and base repository before review. Require checks on the reviewed head.
   Open the CI run for that head and check **CI selection** for the selected
   test families. The **API E2E plan** job uploads
   `api-e2e-attempt-<attempt>-plan`. Find each API suite's shard in its
   `plan.json`. Open the corresponding **API E2E shard (…/…)** job and search
   its log by suite filename.
   For inherited scenarios, follow [the browser test guide](../frontend/testing.md#write-a-browser-test-for-the-product-settings)
   to adapt account and organization access.
   For browser tests, open the assigned group from **Web E2E plan**, then search
   **Run isolated E2E lane** by test title. Record one inherited test and one
   product test, their results, and **CI required** from the same run and attempt.
   Compare with the product PR base. If the product already replaced a starter
   scenario and the base collects only the product's access refusal case, keep
   that case runnable in its lane with the same identity. The ordinary
   comparison keeps it mandatory. Remove any local exception for the old
   starter case once it no longer appears in the product base. Keep declarations
   already accepted in `case-replacements.json`. Use the
   [replacement procedure](ci-security.md#replace-a-mandatory-browser-case-in-a-fork)
   if this update replaces a case that still runs in the base.
   If CI names a spec without an executor, see [test selection](ci-security.md#selection-modes).
   Share test names and outcomes. Review and redact logs before sharing them.
   After delivery, open **CI selection** on product main. It links the successful
   PR run when CI verifies the same base, code and settings. Otherwise it
   explains why CI runs the applicable tests on main.
   See [CI after delivery](ci-security.md#ci-after-delivery).

   Deliver with a **merge commit**, never squash or rebase, in strict, flexible and custom modes alike.
   Use `-R OWNER/PRODUCT` on CLI delivery commands too. Squashing loses source ancestry and can repeat old conflicts.

6. After delivery, fetch product `main` and prove the selected source remains its ancestor:

   ```sh
   git fetch origin main
   git merge-base --is-ancestor "refs/tags/amcore/$TARGET_TAG^{commit}" origin/main
   ```

   Exit 0 proves ancestry only. Record source tag/SHA, product merge SHA, checks and required deployment actions in the product PR.
   Deploy separately through [deployment and migrations](deployment.md); source merge does not deploy or undo SQL.

Do not use GitHub **Sync fork / Update branch** for this product workflow.
It does not supply the selected-tag update branch, validation and review sequence above.
Exact behavior on a diverged Fork with its rulesets remains unverified.
Taking every tag does not guarantee fewer conflicts. You may skip tags after reading their instructions;
obey mandatory intermediate releases or migrations. Break a difficult update into smaller steps only when useful.

## Check for losses during an update

In one shell at the product root, [verify product commit P and release U](#update-to-a-selected-release). Check even clean merges. Stop on unexpected errors.
Use a private directory outside the checkout with space for two installs. Worktrees share Git data and do not sandbox code.
Review scripts, dependencies and settings before execution. Keep lists and logs private. Use a shell without CI variables, live secrets or database access.

1. **Before merging**, save both sets of changes and the original browser list.
   From P, record who can sign up, create organizations and enter staff administration.
   Cite the product rules, exceptions and examples of allowed and denied requests, even for custom code.
   Use each copy’s pinned tools. Check the original copy A before and after listing. Require HEAD `P` and empty `git -C "$A" status --porcelain`.

   ```sh
   G=$(pwd -P) && B=$(git merge-base "$P" "$U")
   D=$(mktemp -d) && D=$(cd "$D" && pwd -P) && A="$D/base" && C="$D/candidate"
   git diff --no-renames --name-status -z "$B" "$P" > "$D/product"
   git diff --no-renames --name-status -z "$B" "$U" > "$D/release"
   git worktree add --detach "$A" "$P"
   (cd "$A" && pnpm install --frozen-lockfile --ignore-scripts && pnpm --filter @amcore/shared build)
   (cd "$A" && node scripts/collect-browser-cases.mjs "$D/original.json")
   ```

   If the old collector or settings are incompatible, agree a supported transition with the owner. Never substitute an empty list.
   In G on your assigned branch, [merge the release](#update-to-a-selected-release). Compare unique conflict paths with both sets, including clean overlaps and new files in customized areas.

2. **After resolution**, review the tool against `U` and stage the intended merge. In `G` keep hooks enabled. Run `pnpm install --frozen-lockfile` and then `node scripts/api-e2e-ci.mjs --check-install`.
   Create C once. Restoring overwrites files. Confirm A and C in the list and check for other work first. Never restore in `G`.

   ```sh
   R=$(git write-tree)
   git worktree add --detach "$C" "$P"
   git worktree list
   test "$C" != "$G" && test "$(git -C "$C" rev-parse --show-toplevel)" = "$C" &&
     git -C "$C" restore --source="$R" --staged --worktree -- .
   test "$A" != "$G" && test "$(git -C "$A" rev-parse --show-toplevel)" = "$A" &&
     git -C "$A" restore --source="$R" --staged --worktree -- packages/shared/src/config/locales.json packages/shared/src/config/admin-console.json packages/shared/src/config/product-admin.json
   (cd "$C" && pnpm install --frozen-lockfile --ignore-scripts && node scripts/api-e2e-ci.mjs --check-install && pnpm --filter @amcore/shared build)
   ```

   Only if settings changed in A, rebuild shared there and run `node "$C/scripts/collect-browser-cases.mjs" "$D/projected.json" --pr-base` in A with a fresh output name.
   Keep A's original [access settings](../product-admin/placement-and-sessions.md#set-product-access).
   Only an older base may lack both `product-access.json` and its compiled export.
   Compare groups, files, IDs, statuses and skip reasons with the original. Explain changes caused by settings separately.

3. **Before the full build**, run all three checks independently from `G` and save each result.

   ```sh
   node "$C/scripts/check-fork-update.mjs" "$P" "$U" "$R" "$A"
   (cd "$C" && node scripts/check-product-admin-placement.mjs)
   (cd "$C" && node scripts/render-product-admin-edge.mjs --check)
   ```

   The first command collects fresh lists with matching languages and panel placement. Old lists with the same HEAD cannot establish coverage.
   It also compares access with P independently of the merged tests. Losing a closed mode, a required file
   or a customized staff file by restoring the base or release version is a violation (2).
   Other edits to the staff file need review (1). Invalid inputs give 3. The highest code wins.
   If P lacks either access file that U introduces and R retains, expect one extra `Review` (1).
   It flags missing history even if you accepted all defaults. Once both files exist in P, this reminder ends.
   Compare all three decisions with your record from P, including the grant query and its dependencies.
   [Trace session evidence](../product-admin/placement-and-sessions.md#choose-staff-admission) through callers.
   Test valid requests, exact refusals without side effects and approved exceptions.
   On a disposable copy, change each restriction in turn. Require the matching test to fail and pass after restoration.
   Check assertions and helpers even when case IDs match. A retained ID proves neither execution nor equivalent coverage.
   File comparison cannot prove equivalent behavior. Exercise both admission and denial after revocation.
   Exit 3 means the comparison failed. Repair the input or environment. Exit 2 requires correcting a violation.
   Stop on startup errors. Keep the full report and raw checklist private. Exit 1 requires review of every listed item.
   The checklist names P, U and R. A comparison that exits 3 cannot provide a complete checklist.
   For each item, record the decision, owner, reason, behavior check, result and any lost coverage in the product PR.
   Use the checklist numbers to match decisions to the private report and redact sensitive details before sharing.
   Compare applicable expectations from both parents with R, including setup, actions, positive and negative assertions,
   side effects and helpers. For a replacement, name the test that preserves each guarantee and record its execution separately.
   Mark each item only after you have evidence or a justified change accepted under team rules.
   Report the reviewed count and open items. Before declaring readiness, match every item against the latest full checklist.
   For example, if the checklist names two specs and you verify only the first, report 1/2 and name the open spec.
   If the second test keeps its ID but drops a check that a refused request leaves data intact, keep the item open.
   Restore the assertion or justify the change under team rules and record the affected test result.
   Escalate access or data risks to the owner. Never waive mandatory checks.
   Even exit 0 requires the behavior review below, including helpers, all three access decisions and each adaptation.

   - Verify access and routes beyond the compared product-admin paths. Even current edge files can omit a lost page.
     Save stale-map failures before [regenerating in the product](../product-admin/placement-and-sessions.md#configure-or-move-the-administration-area).
   - Compare direct requirements by manifest and section. Types cannot replace runtime packages. Check imports, versions and the resolved graph.
     A missing route or requirement violates the check if either parent added it or both retain it. Review a deletion against a competing edit.
   - [Check product registrations](#preserve-product-registrations) against P even when the automatic comparison passes.
   - Compare [browser expectations](../frontend/testing.md#write-a-browser-test-for-the-product-settings)
     with the pre-update product. Keep the approved decisions even if the merge
     also changed the matching implementation. Document which actions a new
     scenario can no longer exercise and run its successors.
   - Compare incoming cases and assertions in each differing spec with the release, even if you kept the old file. Inspect helpers too. Review changed or lost groups even if every case has [valid replacements](ci-security.md#replace-a-mandatory-browser-case-in-a-fork).
     Verify skips (e.g. `requires:multiple-locales` only with one language), execution by ID and inherited exceptions against committed history. Provide separate runtime proof for `heavy-off`.

   Keep new release tests with a working executor whenever applicable. Preserve the first failure if a test needs incompatible settings. For example, `organization-access` needs its own fixture, open signup and path administration.
   For a spec present only in `U`, write a product test in a changed or new file with a configured executor.
   Give it a unique `case-id` annotation. Both that ID and its Playwright ID must be new across all projected product groups, including skipped cases.
   Refresh the copies as in step 4. Append one option per distinct file and ID to the first command on each comparison, for example
   `--adapt=apps/web/e2e/organization-setup/organization-access.spec.ts=invited-staff-access`.
   This local link requires review (exit 1). It verifies selection only. Run the test and compare setup, actions, assertions and outcomes with every release case.
   Record the link, execution evidence and any lost guarantees in the product PR. Keep mandatory base cases under the [replacement procedure](ci-security.md#replace-a-mandatory-browser-case-in-a-fork).
   Never add a release-only source to `case-replacements.json`. An unchanged move to a new selected spec needs review without the option.

4. **After edits**, refresh `R` and repeat from the two restore commands. Reinstall for changed dependencies and rebuild affected shared output.
   After a hook changes the tree, require a clean checkout and exactly `P U` from `git show -s --format=%P HEAD`. Use `R=$(git rev-parse 'HEAD^{tree}')`.
   Reconcile the checklist with the new report. Reuse decisions only where the finding and its evidence still apply.
   After verification, inspect both copies including ignored files. Save evidence elsewhere. Remove only your disposable copies with `git worktree remove "$A"` and `git worktree remove "$C"`.
   Use `--force` only after confirming every remaining change in that copy can be discarded. Keep the product branch and follow [recovery](#abort-recover-or-take-a-partial-fix) on failure.

## Use or move the password form in a fork

After updating to a release with [profile password change](../auth/email-auth.md#change-a-password-from-your-profile),
deploy the API and web from the same revision. The standard account menu
includes the form. A custom menu can keep the standard profile dialog or
place the form on an existing protected settings page.

For example, render this inside your portal settings composition:

```tsx
import { ChangePasswordForm } from '@/features/auth-change-password'
import { ClientMessages } from '@/i18n/client-message-boundary'

export function PasswordSettings() {
  return (
    <ClientMessages namespaces={['account', 'auth']}>
      <ChangePasswordForm className="max-w-md" />
    </ClientMessages>
  )
}
```

Include only namespaces absent from the parent. Keep the existing authenticated
layout and Query provider. The form reads the current session and uses the
standard same-origin adapter at `POST /api/auth/change-password`. Use `className` for layout and the
product's shared UI theme for control styling. Give multiple custom forms distinct
`idPrefix` values so each label points to its own input. Product administration supplies
`actionBase="/product-admin/auth"` and the existing product administration
paths for sign-in and sign-in-again. See the [standard header](../../apps/web/src/_app/product-admin-header/index.tsx).

Find `ProductAdminHeader` and `ProductAdminSiteLink` under every staff alias.
Move their imports from `@/_app/product-admin` to `@/_app/product-admin-header`.
Move edits from `_app/product-admin/ui/header.tsx` to the linked file. Import it only in the protected layout.
Check web types, route budgets, staff login, the website link and sign-out.
Roll back the file and imports together.

If your custom profile also replaces the no-password view, link to the
existing password email flow when the current user's `hasPassword` is false.
After deployment, verify the form in the languages your product serves.
Sign in twice with a test account, change its password, and confirm both
sessions end. Verify the default and custom placement if you serve both.

## Preserve product registrations

1. List product additions from the **pre-update commit** and compare them with the resolved tree.
   The local comparison cannot detect a missing API operation and matching test removed together.
2. Keep the release's calls to the [product lists](../backend/architecture-and-conventions.md#5-register-in-the-correct-process-role).
   On first adoption move module registrations, shared exports and API checks to the respective product files once.
   Compare paths, methods, responses, security, uploads and named assertions in [the product inventory](../backend/architecture-and-conventions.md#tests).
3. Move added messages into [product catalogues](../frontend/i18n-and-errors.md#recipe-add-a-ui-string).
   Compare every language by nested key and value. Keep deliberate edits to existing messages in place.
4. Verify actual access and denial, worker routes, registered jobs and effects, built exports, rendered copy and stand preparation.
   Stop on unexplained differences. For a return to the older layout, restore registrations and checks
   in the original lists and combine both files per language without overwriting siblings. Remove duplicate wiring.
   Repeat the checks and follow [recovery](#abort-recover-or-take-a-partial-fix).

## Resolve common conflicts

| Area                      | Preserve and verify                                                                                                                                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependencies and lockfile | Combine intended manifest requirements, resolve with the pinned pnpm version, inspect the lock diff, then verify frozen install. Never blindly take one lockfile side                                                                           |
| Android Back              | Screens using the updated shared components need no changes. For copied wrappers and custom popups, see [Shared UI](../frontend/shared-ui-and-shadcn.md#android-back-in-a-group-of-popups).                                                     |
| Messages                  | Keep upstream and product keys in every catalogue. Separate product namespaces may help but do not guarantee conflict-free merges                                                                                                               |
| Composition and exports   | Preserve product registrations and inspect upstream API changes. Type errors help; a clean merge can still remove a used export                                                                                                                 |
| Prisma                    | Preserve shared migration files; inspect both schema changes and SQL effects. Different filenames can still create the same column                                                                                                              |
| Identity and settings     | Preserve product identity, original provenance, team process and queue references, Git workflow policy, locales, Console mode/alias and product-admin host/path. Regenerate edge mappings from the retained settings                            |
| README and releases       | Keep product identity/introduction in README. Leave root CHANGELOG.md AMCore-owned and unedited by the product; put product notes in a separate named file such as PRODUCT-CHANGELOG.md. Product package version is not an upstream sync marker |

Compare the [UI design field](../frontend/ui-design.md), including a deferred choice,
and the team's own agent instructions before and after the merge. Existing products
can choose a mode without running initialization again.

Keep the product's root `DESIGN.md` when updating AMCore. If upstream changes
the [template](../frontend/examples/DESIGN.template.md), review its changes separately.
After merging, compare the product file against the pre-update version. Apply
changes to the product's design decisions after owner agreement.

Keep product contributor instructions and the PR template aligned with the separate product notes file.
Do not resolve an ambiguous identity, permission or data conflict by taking an entire side.

## Preserve database history and rehearse data changes

Never edit, delete, rename or squash a migration after it reaches shared `main`/a release,
or after applying it to a database you intend to retain. Unshared, unapplied work may still be corrected.
**Script contracts** (or **CI required** in reduced mode) compares migration files with the PR merge checkout's first parent.
After a direct push to `main`, it compares them with the previous commit recorded in the push event.
It accepts new migrations and rejects edits, renames or deletions of existing migrations.
The workflow fetches the full history and verifies that `HEAD` matches `GITHUB_SHA`.
A PR checkout must have both merge parents. A missing baseline on an existing branch fails the check.
When CI credits a verified PR, the [main summary links to that PR's result](ci-security.md#ci-after-delivery).
It does not detect two newly added migrations creating the same object or prove that SQL is safe.

Use [the two-history example](fork-update-checks.md#rehearse-both-histories) for a worked upgrade.
Before rollout, use owned disposable databases and a verified backup/restore procedure:

1. Upgrade a seeded database representing the old product, including its product migrations.
   Exercise both `migrate deploy` and the local `migrate dev` path on separate disposable copies when relevant.
   Include the case of an older-named pending upstream migration after a later-named product migration.
   Observe shadow-database replay, statuses and checksums. Stop on unexpected drift/reset prompts; never accept reset automatically.
2. Replay the full combined history into a fresh database. Compare its schema, constraints/indexes and preserved data invariants with the upgraded database.
   Inspect migration ledger names/checksums separately; timestamps need not match.
3. Compare EACH database with the merged Prisma schema using the installed version's `prisma migrate diff` command.
   Check CLI help for that version. Two databases can agree and both disagree with the intended schema.
4. Stop before application rollout on any migration failure. A duplicate table/column can fail even when Git merged cleanly.
   Restore a known-good snapshot and verify data and ledger using the [recovery runbook](backup-restore.md).

Before rollout, validate your product's migrations, production volume and custom grants.
Starter fixtures do not prove these product-specific properties.
Use product-owned tables/fields where suitable, but prefixes do not prove collision safety.
A later compensating migration cannot repair a fresh replay that fails before reaching it.
`migrate resolve` changes bookkeeping, not data: never mark an upstream migration applied merely because one column exists.
Any forward reconciliation needs proof of the complete effects, including partial failure, on BOTH fresh and upgraded databases.
Until that proof exists, stop and use restore/manual expert reconciliation. No automatic reset, rebaseline or shared-history rewrite.

## Abort, recover, or take a partial fix

- Before committing an unresolved merge, use `git merge --abort` from the recorded clean starting point.
- For an unpublished committed integration, preserve the branch and evidence; resume from the recorded pre-update commit on a new branch.
  Do not rewrite a shared branch. For deployed data, follow database recovery; a Git revert does not undo SQL.
- After accidental squash delivery, stop. Establish exactly which source changes were integrated and retained.
  An expert may record ancestry with `git merge -s ours` only after reviewing proof of complete prior integration.
  It brings in no source content: an omitted security fix remains omitted. It is never a conflict shortcut.
- For an urgent cherry-pick/manual port, inspect dependencies and migration prerequisites, record the source SHA, and test the adapted fix.
  This is partial adoption, may add future conflicts, and does not claim the entire release is integrated.

A failed, missing or skipped required check blocks acceptance. Save the first failure.
Within existing authority, diagnose it, correct your integration and repeat affected checks after the fix.
Continue independent safe checks. Never retry blindly or waive required CI. Ask the owner about unresolved gaps,
changed requirements, data risks, migration failures, uncertain outcomes of dangerous actions or missing authority.

Agents stop on unrelated history, moved/unverified tags, wrong PR target, ambiguous security/data conflicts,
unknown rollback, missing checks or unavailable entitlements. Do not bulk-select a side or invent a repair.
GitHub Fork tag copying and same-account self-fork availability remain unverified here;
the copy rehearsal cannot establish Fork-only state. Check an authorized second account/organization when needed.

## Beta compatibility and release notes

During beta, incompatible changes to documented integration contracts receive explicit notice and instructions, not an immutability guarantee.
These contracts include backend extension recipes, documented product-admin/headless APIs, HTTP/auth/shared types used by those recipes,
settings/env schemas, toolchain commands and deployment inputs. Other source paths/exports have no stability promise merely because a barrel exports them.
Changes affecting authorization, stored data, queues, storage keys, host/session/locale routing or security checks also need an action note.
Extension-fixture changes trigger review; they do not automatically prove a breaking public change.

Use this note form: **Breaking for <affected consumer>**; old/new behavior; required action and order;
verification; data and rollback limits. Read each note before choosing the update target.
Security fixes target the latest published minor only; no older-minor backports or SLA are promised.
See [security policy](../../SECURITY.md). A manual port is product-owned, not upstream support for an older line.
AMCore remains 0.x until a deliberate stability decision; no 1.0 date is promised.

There is no beta update bot or codemod. Reconsider codemods when a real product needs repetitive, deterministic edits
that type errors/manual instructions cannot adequately guide, and customized fixtures demonstrate a benefit.

## Optional thanks

If AMCore helps your project, consider giving it a star on GitHub.
An optional text badge needs no image or tracking service:

```markdown
[Built with AMCore](https://github.com/alex-morozov84/AMCore)
```

The badge is not required, implies no endorsement, and does not replace the MIT copyright/license notice.
Agents never star AMCore or add a badge to a product on their own.

## Platform references

[GitHub Fork visibility](https://docs.github.com/en/pull-requests/reference/forks),
[Fork creation](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/fork-a-repo),
[workflow disablement](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows),
[CLI default repository](https://cli.github.com/manual/gh_repo_set-default),
[ruleset availability](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets),
[security feature availability](https://docs.github.com/en/get-started/learning-about-github/about-github-advanced-security),
[Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).
Platform availability can change; verify it for the destination before setup.
