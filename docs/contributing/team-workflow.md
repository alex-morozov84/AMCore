# Work on a product based on AMCore

Use this process to take an idea through implementation, review and delivery.
Start with [project context](../../PROJECT_CONTEXT.md#team-process). It points to
the team's rules and task queue. For Git delivery and verification commands,
use [contributor instructions](../../CONTRIBUTING.md).

## Record the task and its owner

Use one permanent task register. The owner or a designated coordinator keeps it
current and agrees priorities and dependencies. An idea in the register still
needs a decision to start. The owner can appoint Agent 1 as the author and
authorize registration in the same assignment. The author registers the task
before creating its branch. Record the expected result, limits, authority and
next actor. Keep the existing tracker and its IDs, or use the
[Git task example](examples/task.md).

### Choose the base for a new task

If the owner specified a base, resolve it to a commit. Otherwise, fetch the
target branch from the product's remote. This example uses `origin` for the
product remote and `main` for the target branch:

```sh
git fetch origin refs/heads/main && git rev-parse --verify 'FETCH_HEAD^{commit}'
```

Use the product's remote name and target branch. If the required fetch fails,
resolve the failure before registering the task. Record the full commit ID
in the task card before creating the task branch.

### Create the task working copy

After registration, run `git worktree add -b <branch> <directory> <base>`.
Use the task branch, an unused directory, and the commit ID from the card.
Start task work in that directory. The primary working copy keeps its changes.

### Assign numbers without a tracker

The authorized author or coordinator creates the register and first card in
the product repository when the first task starts. Record the register branch
and location in Project Context.
The suggested branch is `team/task-register`, with `team/tasks/README.md` as the
register and permanent number ledger. Keep feature commits on their task branches.
In a public repository, published task records are public. Use an authorized
private tracker for sensitive work. Create the register branch in a separate
working copy. For example, from the product repository:

```sh
git worktree add -b team/task-register ../product-register HEAD
```

Use an unused local directory in place of `../product-register`. If the branch
already exists, use its existing authoring checkout.

1. For parallel work, designate one coordinator to assign numbers. The person
   assigning numbers checks the current register commit and is its sole writer
   during allocation. In one commit, add the next number and its card,
   with the author, intended branch, base commit and branch status. Start at
   `T001`, then increment the last allocated number. Retain all numbers in the
   ledger, including closed and canceled ones.
2. Confirm the register commit and task ID before creating the feature branch.
   If the coordinator and author are different people, the coordinator passes
   the commit and ID to the author. From any linked worktree, read the record with
   `git show team/task-register:team/tasks/README.md`. In separate clones,
   confirm the card and number in the shared register before handing off the
   number or creating the branch. If publication fails, check the current
   shared register before resuming. If the record is unavailable, wait for the
   coordinator to confirm it.
3. After an interruption, check the task card and whether its branch exists.
   Reuse the task number. If the branch exists, continue from its current HEAD.
   If the branch is pending, [create its working copy](#create-the-task-working-copy)
   from the base in the card. Have the coordinator record the result.

## Choose the route by impact

### Restore agreed behavior

Use one card or PR. Record the defect and expected result. The author makes
the correction, runs the smallest relevant checks and checks documentation
impact. For a visible UI fix, verify the working screen and give the owner
the address, action and expected result. Wait for another owner acceptance
only if the owner asked or the change needs a material new decision.
Have an independent reviewer [check the finished candidate](#check-the-operation-in-review).
If no reviewer is available, keep that step open in the task. Self-review can
support the candidate.

### Plan a consequential change

Use this route for new user journeys, access rules, shared contracts,
architecture or data changes. The owner appoints an author and an independent
reviewer. If the owner has not chosen a reviewer, ask before involving anyone.
Offer an independent agent or a separate session provided by the owner.
For a separate session, give the owner a neutral brief ready to forward.

1. Give both a neutral brief. The author investigates existing behavior and
   options. Before implementation, find a working example for each new or
   substantially changed operation. Point to the code that ensures the behavior
   and explain what to reuse or adapt. One example may cover several operations.
   If no example fits, show the closest relevant code or guide, explain the gap
   and specify how to verify the proposed behavior. The reviewer researches
   independently before reading the proposal.
2. Compare findings. The author consolidates the outcome, scope, alternatives,
   risks and checks. The reviewer checks the plan, then the owner decides
   material choices and authorizes implementation. If scope grows, pause that
   part for agreement and continue independent authorized work.
3. The author implements, checks and updates documentation. For consequential
   UI changes, agree the journey and presentation before implementation.
   [Prepare the owner preview](#prepare-the-owner-preview) with its URL, role,
   safe fixture data, action and expected result. Follow its first-preview check
   budget. Cover the remaining affected states, accessibility, viewports and
   languages before final review. Record what the owner accepted.
   Before final review, record acceptance of the preview or the owner's explicit
   decision to skip it.
4. The reviewer [checks the whole result](#check-the-operation-in-review) at the exact
   base and head. Record separate verdicts for product behavior and
   documentation. After fixes,
   review the affected behavior and interactions on the new revision.

For product UI work, [derive the required steps independently](../frontend/ui-design.md#check-for-missing-work)
before reading the author's plan. Check the original list again on the preview build.

See the [plan and review example](examples/plan-and-review.md).

### Prepare the owner preview

Use this step for review in the starter and in products that use the included
process. Follow the product's selected team process for approval and handoff.

#### Before the first UI preview

For a new or substantially changed screen, apply the
[UX checklist](../frontend/ux-checklist.md) to one safe main scenario before showing
it to the owner. Check compilation and runtime errors that prevent inspection.
Use the same candidate and stand for both passes. Leave full suites and other
affected paths for later. Run the applicable checks at the usual delivery stages.
Add a check before showing only when a concrete risk prevents safe inspection.

1. Give the author and reviewer the same role, starting situation and goal.
   Each independently starts from the real entry point, reaches the visible
   result, and examines desktop and phone screenshots. Use separate safe test
   data when actions write. One pass per person is enough for the first preview.
   If form behavior changed and retry is safe, include one representative error,
   a correction and a successful retry in that scenario.
2. The author focuses on components, composition, states and errors. The reviewer
   focuses on whether a new user can understand the actions, navigate and avoid
   unnecessary steps. Each records observations before they compare findings.
3. The author fixes agreed findings and repeats the affected part before handoff.
   If the main path changed materially, the reviewer rechecks it. Record the
   revision, observations, fixes, checks and gaps in the existing task record.

#### Preview links and handoff

1. Before starting the stand, check that the working copy and commit match
   the version the owner agreed to review. Use the task's working version
   when that is the agreed target. Use the latest `main` only when the owner
   agreed to review that version. [Check the profile and product restrictions](../operations/local-stands.md#choose-a-profile).
   If a closed product lacks a compatible profile, report the gap. Keep the restrictions. Start the
   [managed preview](../operations/local-stands.md#what-an-agent-gives-the-reviewer)
   from the matching working copy. Use separate stand IDs for parallel tasks.
2. The stand's `preview-verified` status records managed checks. For HTTPS,
   first open the exact URL in an ordinary browser on the review device.
   Check that the browser shows no certificate warning before signing in.
   If a warning appears, stop before sign-in and follow the
   [platform instructions](../operations/local-stands.md#open-an-https-preview-on-the-mac).
   If the owner approves a trust change, prepare it and let the owner confirm
   any operating system prompt. For every preview, verify sign-in for the
   required role and check the agreed screen before handoff.
3. When the agreed screen supports phone access, prepare the
   [private Wi-Fi preview](../operations/local-stands.md#review-a-preview-from-a-phone-on-the-same-wi-fi).
   Use one HTTPS stand for the same screen, including enabled panels, on both devices. Reuse an
   existing compatible stand for the task. Reuse trust from earlier previews
   on the same Mac. On a new phone, provide
   the public certificate or profile and the steps the owner needs.
   If you cannot use the phone, ask the owner to confirm that the exact
   phone URL opens without a certificate warning and that the required role
   can sign in and reach the agreed screen.
4. For an eligible protected demo screen, [issue a fresh computer link](../operations/local-stands.md#open-a-signed-in-preview-on-this-computer) after checking the role. Never encode it in the phone QR. Use the ordinary URL and manual login for product profiles, MFA simulations and unsupported stands.
   Send the computer link and any phone link together. Include the role,
   test credentials, source hash and steps. State which device and role
   you checked. If an address changed, identify the previous link as stale.
   [Open the phone QR](../operations/local-stands.md#handoff-a-preview-with-a-phone-qr)
   on the owner's computer during the handoff. If you cannot use the phone,
   still open the QR on the Mac. Do this when the process calls for an owner
   preview and when the owner requests one.
   For a new build of the same preview, keep the worktree, stand ID and data.
   Tell the owner when the saved link or installed icon is ready again.

### Check the operation in review

For each new or changed operation, independently trace the main risk from its
trigger to an observable result on the reviewed revision. Record the condition,
expected result and evidence. Say when a check is only proposed. Use the working
example when one fits. Otherwise, trace the agreed contract in the candidate.

### Run two pairs in parallel

Agree owners, a known base, shared contracts and integration order up front.
Give each task one author at a time, its own branch and working copy, and a
separate [managed stand and database](../operations/local-stands.md) when it
needs runtime. A reviewer who works concurrently checks a fixed commit in
a separate checkout. Avoid touching another task's Git index or services.

Overlapping migrations or API semantics can require ordering even when files
differ. Put the dependency in the queue. When the first change lands,
synchronize the second task and retest affected interactions. When a transfer
involves parallel branches or a shared stand, give the next contributor the task, authority, checkout, branch, base/head,
observed checks, stand ownership, limits and next action. The new contributor
uses that record to continue.

For a routine handoff, use a current task card, accessible materials and a
clear next action. Check that the recipient can reach the agreed plan and
design from their own checkout. If they need the prototype, link its exact
version and say how to open it. Otherwise record the agreed design and how to
check it. Before asking the owner to choose a design, check that they can open
each option you present. If publication is deferred, use an authorized way to
share the materials locally.

### Transfer the next action

When another contributor must act, send the owner a copyable prompt with
the task, recipient, accessible references, authority and next action.
Use the team's existing task record. Check where you may write before
saving the handoff. If only the owner needs to decide, ask in the current
session.

For a review handoff, identify the exact candidate and evidence revision.
The reviewer saves separate product and documentation verdicts in the
agreed place outside the candidate. Before sending the prompt, reconcile
open findings with decisions and evidence added since the last summary.
Return every open finding to the author after a refusal. On repeat review,
show the changes to the candidate and evidence separately. Carry forward
checks that still apply.

If the reviewer cannot write anywhere, include the full verdict, findings
and evidence needed to continue in the prompt itself. Explain the result
and limits to the owner, then stop writing after the transfer. See the
[review refusal example](examples/plan-and-review.md#return-a-review-refusal).

## Verify the result and the instructions

Before scheduling checks, compare the changed risks with the project's
[CI selection](../operations/ci-security.md#selection-modes). Authors and reviewers
must not manually run a check locally when CI covers the same behavior under
equivalent conditions. Keep required Git hooks, pre-publication safeguards and
owner previews. Run the [smallest local check](../operations/adding-tests.md)
for gaps, including product scenarios, settings or devices CI cannot exercise.

Verify that each required case ran and passed on the reviewed revision.
An inapplicable job needs no local run.
If CI is absent or misses a required case,
cover the gap locally where permitted or report it as unresolved. Keep all
required CI gates. To diagnose a failure, reproduce only the affected case.
Retain the first failure and distinguish an environment problem from a product
defect. When replacing a test, record the retained witness, the controlled
fault it detects and any lost coverage. A mock browser lane does not prove
real service integration.

Use the [documentation guide](../documentation-guide.md) to identify the
reader, entry point, expected result and recovery path. Check the facts
against code, inspect links and run applicable examples. Check OpenAPI,
environment examples and skills when their contracts change. Record what
you ran separately from what you inspected.

For a new or materially rewritten instruction to act, or a procedure involving
security, an irreversible step or a choice between paths, the author arranges
a fresh reader. Give that reader the intended public or authorized materials
and tasks from discovery through recovery. Keep author discussion and answers
out of the exercise. Ask the reader to explain actions, expected results and
uncertainty without executing commands. Save the original response and the
revision. Correct material gaps and repeat affected scenarios. The reviewer
checks the evidence and final text. For changed agent instructions, observe
a fresh agent acting on them as a separate check.

If product work reveals a shared problem or capability, use
[Report a finding to AMCore](../../CONTRIBUTING.md#report-a-finding-to-amcore).
Keep the product task in its own queue.

## Deliver and close

Install and [verify Git hooks in the authoring checkout](../operations/ci-security.md#local-commit-hooks-scope-and-limits).
Use an isolated checkout to confirm that Git calls the message hook and rejects
an invalid message. The inherited commit hook also restricts attribution
trailers. Use the [verification results](#verify-the-result-and-the-instructions) for the exact revision.
When the base changes, revisit affected interactions and recheck them.
Apply the declared Git delivery mode and verify live protections separately.

Keep permissions for push, PR, merge, release and deployment distinct. In
`flexible` and `custom`, follow the product's Git rules, including delivery
without a PR where allowed. For `custom`, find those rules through
`Workflow reference` in Project Context.

After authorized delivery, the author completes these steps.

1. Verify the delivered commit in the target branch. For a squash merge, use
   the PR to identify the resulting commit. Record the delivered commit,
   decisions and check results on the card in the permanent register.
2. After you verify the delivered commit, complete routine cleanup without
   waiting for a separate instruction from the owner. Remove the task's
   temporary resources under the agreed retention rules.
   Follow the [stand closeout procedure](../operations/local-stands.md#closeout-before-removing-a-checkout)
   before removing the task's working copy. Remove the working copy and the
   task's local and remote branches. In `strict`, check whether
   [GitHub already removed the remote branch](../operations/ci-security.md#strict-security-setup-after-forking).
3. Verify that the task resources are gone and that the permanent register and
   shared stands are intact. Record the cleanup result on the card. The
   coordinator or an authorized author then closes the card. If cleanup is
   incomplete, keep the card open with the reason, responsible person and next
   action. For each deferred item, record the reason, responsible person,
   restart condition and link.

Assign ownership for ordinary, major and urgent dependency updates. Use the
existing [CI and security guide](../operations/ci-security.md). Keep product
release notes separate from AMCore's history. For release and deployment,
use the [contributor guide](../../CONTRIBUTING.md) and [deployment guide](../operations/deployment.md).
For updating the starter, preserve source ancestry and applied migrations
as described in the [fork guide](../operations/updating-a-fork.md).
