# Release AMCore source

Only `alex-morozov84/AMCore` maintainers use this helper. [Forks](updating-a-fork.md) choose their own process.

Use Bash, Git, the root Node version, [installed dependencies and hooks](../../CONTRIBUTING.md)
and authenticated GitHub CLI. Work from a clean, full checkout with canonical SSH or HTTPS
`origin` for fetch and push. The operator needs PR and contents write access (including drafts),
CI read access and normal merge permission. Never bypass rules. No extra app or token is required.
The helper writes only two local files with `prepare --write`. The operator checks CI, approvals
and remote state and runs each external write separately. Stop on any error or unknown result.

## Prepare

1. Agree on a later stable version (stay on 0.x while the contract evolves) and date with the owner.
   Replace the example values. Keep a private, persistent directory outside Git for this release.
   Save approvals with scope and revision there. Reuse the directory on recovery. Never overwrite approved files.

   ```bash
   R=alex-morozov84/AMCore
   V=0.17.0
   DATE=2027-01-15
   T=v$V
   B=chore/release-$T
   D="$HOME/amcore-$T"
   set -o noclobber -o pipefail
   mkdir -m 700 "$D"
   git fetch origin main --tags
   git switch -c "$B" origin/main
   node scripts/release.mjs prepare "$V" "$DATE"
   ```

2. Check the printed base, previous annotated tag ID, changes, entries and proposed edits.
   Compare the previous release with its published SHA. Before each remote write and on recovery,
   inspect `gh api --paginate "repos/$R/releases"` including drafts, `gh api "repos/$R/releases/latest"`
   and `git ls-remote origin "refs/tags/$T" "refs/tags/$T^{}"`. Expect the previous release as latest,
   no newer release and no target until created. Stop for unexpected state. A 404 alone proves nothing.
3. Run `node scripts/release.mjs prepare "$V" "$DATE" --write`. Review `git diff`.
   Commit only the root version and dated CHANGELOG with fresh Unreleased and comparison links as `chore: release vX.Y.Z`. Use normal hooks.

## Write for a developer

Write `$D/draft.md` in English. Start with `# AMCore vX.Y.Z · What the developer can do`,
then a blank line and the body. Omit the automated footer. Read the actual diff, CHANGELOG and
changed guides. Link to `https://github.com/alex-morozov84/AMCore/blob/vX.Y.Z/...` and verify paths
and headings locally. The first screen should explain value, affected users and urgent actions.
For every release, including fixes, tell fork owners to read the target guide and save their
original access decisions and browser list **before merging**. Link to the release tag’s
`docs/operations/updating-a-fork.md#update-to-a-selected-release`. Check this in the rendered preview.

- For a feature release, show one to three realistic tasks with a result and constraints.
  Include compatibility, steps before merging or building, migrations, verification and rollback limits.
  Use an accessible screenshot with synthetic data only when it clarifies a visible change.
- For a fix, give the symptom, affected setup, action and check in a few lines.
  Keep all necessary upgrade warnings. Leave the full history in CHANGELOG.

## Review and merge

1. Run `node scripts/release.mjs render "$D/draft.md"` after committing. Save the approved draft
   as `$D/approved.md` and the rendered preview, version, base SHA, previous tag ID and PR tree
   (`git rev-parse HEAD^{tree}`) together. Only the footer SHA may change without renewed review.
2. With owner approval, check `gh pr list -R "$R" --state all --base main --head "$B"`.
   Resume the matching PR. If absent, push just the branch with `git push --no-follow-tags origin "$B"`.
   Fill the [PR template](../../.github/PULL_REQUEST_TEMPLATE.md) in `$D/pr.md` including the preview.
   Run `gh pr create -R "$R" --base main --head "$B" --title "chore: release $T" --body-file "$D/pr.md"`.
3. Set `PR` to its number. Require normal review, current base and successful required checks on the final
   PR revision (`gh pr checks "$PR" -R "$R" --required`). Confirm the approved tree. With owner permission
   squash that revision into main. Check the merged PR, base, head and commit on GitHub.

## Publish

1. Fetch main again. Set `SHA` to the full `mergeCommit.oid` from `gh pr view "$PR" -R "$R" --json state,mergeCommit`.
   Require MERGED. Compare `git rev-parse origin/main "$SHA^" "$SHA^{tree}"` with that SHA, saved base and tree.
   Require successful separate push CI on that exact main SHA. Inspect the complete run and attempt with
   `gh run list -R "$R" --branch main --event push --commit "$SHA"` and `gh run view`.
   Check deployment triggers. If publication promotes images, require [staging evidence](ci-security.md#pr-post-merge-and-release-evidence) first.
   Record that run URL in `$D`. Require matching build, staging and promotion digests from the deployment owner.
2. Render to a fresh file. The title is on line one. The body starts on line three.

   ```bash
   F="$D/final"
   node scripts/release.mjs render "$D/approved.md" "$SHA" > "$F"
   ```

   Compare with the approved preview. Obtain owner approval for the exact tag, SHA, title and body.

   ```bash
   git fetch origin main && test "$(git rev-parse origin/main)" = "$SHA" &&
     git tag -a "$T" "$SHA" -m "$T" &&
     git rev-parse "refs/tags/$T" > "$D/tag-id" &&
     git push --no-follow-tags origin "refs/tags/$T:refs/tags/$T"
   ```

3. Check the saved tag object ID and target before creating the Release. Recheck remote state and approvals.

   ```bash
   ID=$(cat "$D/tag-id")
   node scripts/release.mjs tag "$D/approved.md" "$SHA" "$ID" &&
     node scripts/release.mjs render "$D/approved.md" "$SHA" | cmp - "$F" &&
     tail -n +3 "$F" > "$D/body" &&
     git fetch origin main && test "$(git rev-parse origin/main)" = "$SHA" &&
     gh release create "$T" -R "$R" --verify-tag --title "$(head -n 1 "$F")" --notes-file "$D/body"
   ```

4. Run `gh api "repos/$R/releases/tags/$T" | node scripts/release.mjs verify "$D/approved.md" "$SHA" "$ID"`.
   Open the canonical URL, check links and confirm `releases/latest` points to this release.

## Resume safely

1. Read local and remote state first. Preserve edits. Repeat preparation before committing only with identical
   inputs and unchanged or already generated files. For changed inputs, text, missing evidence, moved main,
   another release, a draft or any mismatch, stop for an owner decision. After squash, always repeat
   `git fetch origin main` and compare `git rev-parse origin/main` with the saved SHA before resuming.
   If different, report `git merge-base --is-ancestor "$SHA" origin/main` (0 means reachable). Keep the original SHA.
2. After an interrupted push compare the saved ID with the local and remote tag IDs. Check the peeled
   `^{}` commit too. A different object on the same commit is a conflict. Never replace, move or delete a tag.
   If absent remotely, push only the verified original object. If present and correct, skip the push.
3. After a lost response repeat reads until certain. Verify an existing Release without writing.
   Create only a confirmed missing Release with still valid approval. Reuse the checked title and body files.
   If a file is incomplete, render into a fresh path and compare again. Never edit or duplicate a Release.
4. If the helper is unavailable, perform the same edits and checks manually. Use `git cat-file -p "$ID"`
   to inspect the annotated tag name and target. Compare the API title, body, tag, URL and public stable
   status with the approved notes, CHANGELOG and comparison links, tag and linked full SHA. Keep all gates.
