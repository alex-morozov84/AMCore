# Use Impeccable locally

Start with the [product's UI design choice](ui-design.md). This guide applies
when a downstream product has selected `impeccable`. The agent organizes the
work. The owner chooses open designs and approves permissions and the plan.
Follow the team's rules for approval and independent review.

## Prepare a local session

The checked combination targets Apple silicon Macs with Node, Chrome and
the system unzip and sandbox-exec tools. Use the approved agent session only
when every input is permitted. The model may receive prompts, selected markup,
events, screenshots and command output. Check these **before** exposing a page or
files. Keep private data out of external services. Use fictional examples.
Permission to use a model does not authorize an Impeccable account or uploads.

1. Obtain permission for the local kit, temporary sketches, execution and required
   review roles. Agree on time, agent usage and repeat limits. Use a private kit
   directory for this product outside Git and automatic skill discovery.
2. On first use, fetch the four public files below. Reuse an existing verified
   kit on subsequent runs. Run from the product root in a POSIX shell.
   Keep the absolute kit path locally. Do not commit it.

```sh
kit=$(mktemp -d /private/tmp/product-design.XXXXXXXX)
release=https://github.com/pbakaus/impeccable/releases/download
source_url=https://raw.githubusercontent.com/pbakaus/impeccable/df119e726bdb4cb2d3a86a9c45b91eaaaabb5135
curl -fsSL "$release/skill-v4.13.16/universal.zip" -o "$kit/universal.zip"
curl -fsSL "$release/engine-v0.1.51/impeccable-darwin-arm64" -o "$kit/impeccable-darwin-arm64"
curl -fsSL "$source_url/LICENSE" -o "$kit/LICENSE"
curl -fsSL "$source_url/NOTICE.md" -o "$kit/NOTICE.md"
```

3. Use separate owner-only directories for session state and the working example.
   Keep them for the whole session, including polling and shutdown. Put only
   approved files and local resources in the working directory. Check scripts,
   links, data and redirects. A separate HOME does not prevent filesystem access.

```sh
session=$(mktemp -d /private/tmp/design-session.XXXXXXXX)
work=$(mktemp -d /private/tmp/design-example.XXXXXXXX)
run_product_design() {
  node scripts/impeccable.mjs "$kit" "$session" "$work" "$@"
}
run_product_design verify
```

4. Expect verification of 4.13.16, engine 0.1.51 and notices. Stop on any error.
   The helper checks pinned SHA-256 values before using local files. It prepares
   fresh tools under the session directory and checks the executable version.
   Use `run_product_design instructions` to locate the verified skill.
   Read SKILL.md once. For its engine commands use `run_product_design`
   only for supported operations below. Stop on an unsupported operation.
   Record the gap and request a decision before changing scope. Avoid the auto-updating launcher, installers,
   hooks, account features, cloud generation and remote resources.

5. Keep telemetry, catalogue access and update checks off. The helper supplies
   DO_NOT_TRACK, IMPECCABLE_NO_TELEMETRY, IMPECCABLE_OFFLINE and
   IMPECCABLE_NO_UPDATE_CHECK. These switches cannot guarantee zero traffic.
   Live and serve-question run under a macOS localhost policy. It can allow
   other addresses of this Mac and wildcard binds. Check the actual listeners
   with `lsof -nP -iTCP:PORT -sTCP:LISTEN` using each reported port. Require
   127.0.0.1 or ::1. Bind any example server explicitly to loopback. Verify the
   policy on first setup and after changes. Never expose helpers to the LAN.

6. Open local sketches with a disposable browser profile. On macOS prefer
   Playwright Chrome with `chromiumSandbox: true` and its default mock keychain
   for fictional data. Keep browser protection on. Apply the request controls
   in [Compare one element](#compare-one-element) before navigation. Do not
   wrap Chrome in the helper's sandbox or reuse its temporary HOME. If macOS
   asks to reset a keychain, cancel and close only the test profile. Never
   reset system settings for a preview.

## Design a new or substantially changed screen

Plan all applicable steps first. A time limit, a low finding count or an agent's
preference never cancels a requirement. Keep the product's own files intact.
Load only the reference for the current stage from the verified directory.

1. Prepare a temporary PRODUCT.md from approved facts and a safe design example.
   Run `run_product_design context` once. If essential facts are missing, use
   the init reference, read the updated documents and resume without a second
   context call. Read craft-floor before editing.
2. Follow shape through the new-work direction choice. When an agreed example
   fixes the actions and both widths, record it and the goal and constraints.
   Skip the interview and the three sketches in step 4. A similar
   screen alone is insufficient to settle the layout.
   Identify the approved source. When it is working HTML, use its code
   and compare with its screenshots. When the source is a graphic mockup,
   follow new-work-comp, including any required component approval.
   Never confirm a new decision on the owner's behalf.
   Use comp-spec on the approved local image and inspect the regions. For
   leading text run `run_product_design font-match --measure ID` then
   `run_product_design font-match --rank ID --text 'Sample'` with the actual
   region ID and permitted text. The renderer requests Google Fonts even in
   offline mode. The helper disables browser discovery for font-match and
   denies its network access. Check the bundled catalogue result, recorded
   choice and spec gate. A browser-unavailable message is expected only
   with a catalogue ranking, a USE line and a stamped catalogue choice in
   the spec (type.chosen.source = catalog and a nonempty stamp).
   Verify normal build-phase advance without forcing it. Compare
   the rendered text with an approved local font at both widths. Stop on
   missing rank, unavailable face or mismatch.
   Catalogue distance alone cannot establish visual fidelity.
3. For an open layout in an existing style derive five to seven structures and
   run concept-seed with `--scope surface` and the applicable mode. For a new
   or replacement style follow new-work-world with `--scope direction` first.
   Follow the actual PRESENTATION and use serve-question. Offline results
   can say `source: degraded` and still request three local HTML sketches.
   Record missing catalogue coverage. If the decision page cannot show them,
   agree on a local browser comparison and record the missing native step.
   Stop for a decision if preferences skip layouts or directions, sketches
   are forbidden or the browser is unavailable.
4. Only when the layout choice is open, show three sketches with distinct
   paths on identical data. Verify **each sketch** at
   1440×900 and 390×844. Resizing the chooser alone can leave a fixed frame.
   Explain actions, context, return and tradeoffs. Recommend one. Wait for a
   real choice. A timeout or sketch selection does not authorize implementation.
   To cancel, keep any explicit decision from chat and stop the unanswered
   round. Verify its saved PID, executable and listening port belong to this
   session. Run `run_product_design serve-question --stop --key KEY` with
   the key from that start. This removes pending answers. Check the port
   closed. Closing a tab alone can leave a server running.
5. After plan approval, continue new-work with that choice. Read, write and
   reread surface-brief. Verify THESIS, OWN-WORLD, STORY, FIRST VIEWPORT,
   FORM and FINISH including the actual seed reference or reason for absence.
   Keep the brief outside served files. Build one solution. Compare the first
   build with the chosen views and actions before refinement. Freeze its
   file hashes. Complete step 1 below on that first version before any
   polish, review fixes or further edits. Keep the two captures and the
   actual click outcome with its revision. Recheck changes on the final version.

## Verify the result

1. Run first-viewport on an approved target with real selectors. It can reload
   and click. Choose a safe reversible action. Inspect both captures, visibility,
   response and actual outcome. Confirm Chromium sandboxing before and during
   launch. CI, dangerous flags or an outer macOS sandbox can cause the engine
   to disable browser protection. In the exact launch context check that
   macOS `sandbox_check(getpid(), NULL, 0)` returns 0 before starting.
   The helper supplies a clean environment. Check the actual child arguments
   for sandbox-disabling flags and confirm the protected renderer. Stop on
   uncertainty or conflict. Request a permitted launch context or record
   the gap and use separate Playwright checks without claiming this step. Never bypass
   existing policy. A reviewed local fictional example with local assets and
   no login may run without an extra network filter only with explicit approval.
   For example, with Python 3 on macOS, check the launch context below.
   Require sandbox_check to return 0 for the launcher and 1 for the renderer
   (use the renderer PID in a separate check). Reject --no-sandbox and
   --disable-setuid-sandbox.
   Substitute your checked URL, selectors and private output path.

   ```sh
   python3 -c 'import ctypes,os,sys; sys.exit(ctypes.CDLL(None).sandbox_check(os.getpid(),None,0) != 0)' &&
     run_product_design first-viewport "$url" --thesis 'h1' --action '#details' \
     --viewport 1440x900 --viewport 390x844 --capture "$session/proof"
   ```

2. For a protected screen use the managed HTTPS stand. Sign in normally with
   a test role. Check the final route, distinct screen content, visibility,
   action, result and return on both widths in Playwright. Keep native
   first-viewport incomplete because it starts a fresh profile. Never export
   cookies, weaken CSP or TLS, or inject Live or detect.js into that screen.
   Keep browser debugging closed unless authorized. For optional detect via CDP
   use a disposable profile, one tab, an exact target and temporary loopback port.
3. Run detect --json on the changed files. Inspect scope, stderr and output.
   Exit 0 means no findings, 2 means findings and 1 means an error.
   A blank report cannot prove coverage. Confirm findings on the actual screen.
4. Use fresh roles without inherited conversations. Pass the verified
   agents/impeccable_finish_reviewer.toml instructions and the choice, brief,
   captures and measurements to the finish reviewer without browser access.
   Record ship, fix, rebuild or recapture. Review new captures in full and
   check fixes within scope. Rebuild requires agreement.
5. Give agents/impeccable_documenter.toml to a separate role. Compare extensions
   against the existing design without rewriting it. For an agreed system change
   prepare DESIGN.md and .impeccable/design.json separately. Show the diff and
   transfer only approved decisions. Obtain a final verdict after the last edit.
6. Run two isolated critique passes in parallel on the same revision. A evaluates
   the design without detector results. B uses its own browser and detector.
   On an allowed example verify detect.js signals, visible highlighting, console,
   response headers and shutdown. Use a separate fictional control with a
   known finding and a policy designed for the exact loopback helper origin.
   The detector needs WebAssembly as well as script access. Plan for both
   when creating a disposable control. Check its script-src for the exact
   helper origin and wasm-unsafe-eval. A script load alone proves neither.
   Verify the visible highlight against the flagged element. Preserve a blocked
   attempt as partial. Never relax a page policy or proxy its headers. Preserve
   both observations before combining. The author also runs audit on this version
   for accessibility, performance, themes, responsive behavior and implementation.
   Where relevant check filter changes on failure and earlier rows after a failed page load.
7. Confirm and combine findings, fix causes and pass both reports to polish.
   After changes to appearance or interaction rerun both independent critiques
   in parallel on the same updated version, repeat affected audit checks and
   obtain current finish and documenter verdicts. Follow the
   [independent preview](ui-design.md#check-for-missing-work) on the final version.
   Keep the team's reviewer separate from the four tool roles.

## Compare one element

When a visual choice arises, offer Live for a browser pick or Generate for an
already identified target. Use [Live](https://impeccable.style/docs/live/) only
on a permitted disposable copy. Generate does not initiate init or document.
Review project commands and verify the selected source. Use a new visible
browser profile with no accounts or extensions. Use the local page, never the
helper port. For automation enable chromiumSandbox and restrict requests,
redirects and WebSockets before navigation. Block service workers.

For a local HTTP example, set `export AMCORE_DESIGN_PORT=48263` in the
session shell, replacing 48263 with the verified loopback server port.
The helper disables default port discovery to avoid probing other projects.
Follow reference/live.md or generate.md. Start live with the documented flags.
Keep live-poll active. The owner selects the element, describes the change,
starts generation and switches variants. The active agent creates variants
from the actual event. Reply and poll again. Recover with live-status or
live-resume. Confirm cancellation leaves the original intact.

Poll normally applies acceptance. Keep the same session, source, page URL,
event and choice. For source_locked wait for the writer to finish. For
markers_share_line move only the marker comments onto individual lines.
Read `_acceptResult` even on exit 0. Require `handled: true` for a completed
merge. For an accept event use --id from id and --variant from variantId.
Preserve --page-url from pageUrl and --param-values from nonempty paramValues
as JSON when supplied. Check `_completionAck.ok` and the source diff.
For either recoverable error retry the exact arguments through
`run_product_design live-accept` before polling further. For receipt conflicts,
other errors or a missing completion acknowledgement, inspect live-status
and live-resume. Reconcile the receipt and source before completing the
event. Stop if the accepted variant cannot be established. Never force a write.

Put multiline style tags on their own lines. For carbonize, move accepted
CSS into the owning stylesheet, remove temporary wrappers and call live-complete.
Stop with `run_product_design live-server stop`, including on cancellation.
Check the diff, markup, computed styles and narrow layout after restarting
without the helper. A successful response alone can hide lost CSS. Transfer
only the choice to the product using its components and tokens. Verify again.

## Choose a focused technique

Use clarify for confusing copy, harden for errors and localization, onboard
for first use, adapt for device issues, layout for hierarchy, typeset for type,
colorize for color, optimize for performance and distill for excess steps.
Use bolder or quieter for emphasis and animate for purposeful motion with
reduced motion support. Reserve delight and overdrive for approved creative
work. Use document for system documentation and extract for agreed reuse.
Craft is a legacy alias for new-work.

## Recover or disable

On missing permission, unavailable roles, an unsafe environment, a checksum
mismatch or tool failure, identify the cause and retry only a safe correction.
Keep the choice. Record the failure, replacement and remaining gap.
Continue the normal AMCore checks under the agreed fallback. Never count
an omitted stage as passed. Stop the preview if the choice, safety or main
journey remains unverified. Report material limitations to the owner.

After shutdown, remove only your temporary working and session directories.
[Change the field](ui-design.md#choose-or-change-the-workflow) to disable use.
Remove only your own kit. Keep product design decisions. For upgrades review
the release, verify signatures, license and notices, change both pins together
and repeat the local and browser checks. Keep the prior verified kit and matching
helper for rollback. Never silently substitute a different release.
