# Share local build and test capacity

On macOS and Linux, AMCore and updated forks share a queue for heavy local
commands. The queue allows one operation at a time by default. A full build
can run several child tasks under its slot. Before a heavy command starts,
the queue checks recent load even if a slot is free. Managed Watch also checks
again before building Docker images and before starting application services.
The stand keeps its slot during either wait. Work already started continues.

Install workspace dependencies in each working copy before using the pnpm
entry points. The queue starts when the package script starts.

1. Start a build or test from the project root using its normal command.
2. Run `pnpm resources` in another terminal. It shows the project, working
   directory, operation ID and status. Requests take slots in registration order.
3. Leave a waiting command open. It starts automatically when a slot is free
   and the load settles.

To cancel a foreground request, press Ctrl-C in its terminal. Resources
created before the wait may still be running. Use the
[`pnpm local` status and stop commands](local-stands.md#develop-a-configured-product)
for a local stand. For a managed preview, use the
[status and stop commands for its ID](local-stands.md#diagnose-a-slow-or-unavailable-stand).

The first waiting row shows its last check after the first sample. A running
stand can show that it is waiting before an upcoming phase. Leave its terminal
open while load settles. Otherwise, check the command's own diagnostics.
A recovering Docker request needs [immediate attention](#recover-after-an-interruption). If there is no row,
check that you used a connected command and that the queue is enabled.

A stand waiting for admission may have no stand record yet. The queue checks
load again after a stand releases its slot. If load readings are unavailable,
the queue uses available readings and admits at most one operation at a time.
If it reports that recovery is unconfirmed or no readings are available, check
access to load readings in your terminal environment. Ask the owner before
changing the shared configuration.

### Report prolonged waits

- If a command reports `recovering`, identify the operation and notify the
  responsible operator immediately. For your own failed build, check
  [standing approval](#use-standing-approval-for-your-own-build) first.
- After two minutes of waiting, check `pnpm resources`. Tell the owner what
  is holding the slot or what the last load check reported.
- If the request still waits after five minutes, check the available CPU and
  memory readings and relevant operation output. Tell the owner what you
  observed, what is still unknown, and which work can proceed. Report an
  unavailable cause as unknown.
- Continue independent work that does not need the slot. Leave other
  projects' processes, containers and settings alone.

Record only unexpected behavior in the project's existing task notes or
findings log. Include when it happened, the operation, relevant load readings,
the observed symptom and the outcome when available. Mark uncertain causes as
unknown. Share the record only when the project authorizes publication.
Omit private fork data.

## Commands that use the queue

| Operation            | Entry points                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| App builds           | `pnpm build`, direct API and web builds, and `pnpm --filter web build-storybook`                                                               |
| Full checks          | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:scripts`, and `pnpm test:stands`                                                        |
| Integration tests    | API E2E and contract runners, web integration and Storybook tests, browser E2E, Console session E2E, and deployment-version rehearsal          |
| Local infrastructure | The startup phase of `pnpm local` and `pnpm stand up/preview`, managed Docker builds, Lighthouse audits, and migrator preparation verification |

Focused lint, type checks and unit tests can run while the queue is full.
Status, plans, cleanup and Git hooks also run independently. A managed stand
releases its startup slot when it is ready. For a foreground Watch, look for
`Auto-update ready`. Watch continues running afterward.

Use the wrapper when running a local Docker build directly. For a manually
managed Compose stack, build first and start the services afterward.

```sh
pnpm resources run --docker -- docker compose build
docker compose up -d --no-build
```

Use `pnpm resources run -- <command>` for another finite foreground command.
Use `--docker` when the command delegates work to a Docker builder. Omit
it for checks that only use ready images. A failed check inside that wrapper
would otherwise leave an unconfirmed Docker operation. Interactive
programs and commands that detach their own background processes fall outside
this wrapper's contract.

## Set a local limit

Create `~/.amcore/resources/config.json` with these settings. All connected
projects for the same OS user read this file. Keep the directory on a local
filesystem that all those projects can access.

```json
{
  "enabled": true,
  "limit": 2
}
```

Use any positive whole number. Waiting commands reread the settings. A higher
limit can admit more requests. A lower limit waits for current operations to
finish. Set `enabled` to `false` to let new and already waiting commands run
without admission. Before re-enabling, let commands started while disabled
finish. GitHub Actions and build steps inside Docker use their existing
execution paths.

Keep the current limit while diagnosing an individual wait. The load check
applies at every limit. Disabling the queue also disables its load check.

WSL projects in the same Linux distribution share its queue and use guest load readings. Native
Windows, separate WSL distributions and separate OS users have separate
execution environments. A sandboxed terminal needs access to the shared
directory. Use the approved launch path for that environment when access is
denied.

## Recover after an interruption

If SQLite reports a busy database, leave the original command running. The
queue retries the blocked database step. It can wait up to eight seconds to
commit a change. It never reruns the payload. If saving the result fails,
check the operation before doing more work. Never remove the queue database
to clear a wait. A missing file can look like a first run to other checkouts.

Run `pnpm resources` again. The queue checks the owner and registered process
groups before it releases the slot.

If you stop a local managed stand, preview or E2E run during its explicit build,
the first stop request cancels application startup and waits for that build.
The slot stays occupied while the build runs. A second signal can force an
interruption. CI and configured deadlines can interrupt the build immediately.

A managed stand records a successful build before it releases the Docker portion
of its slot. If the process exits between these two steps, use the stand's
[recovery commands](local-stands.md#target-and-cleanup-safety) from its own checkout.
They can apply the saved result without accepting risk. A waiting command resumes
when the slot is free and the load settles.

A row marked `recovering` with `Docker outcome unconfirmed` still consumes a slot.
For a linked managed build, the row shows the stand ID and build attempt.
If the row shows `Stand checkout`, use that path for all stand checks and commands.
The other path is where the outer operation started.
If the row shows a stand ID and only one path, use that path.
Match the checkout, stand ID and build attempt before acting.
With only a log, follow [mobile launch diagnosis](local-stands.md#diagnose-a-mobile-launch-failure)
and investigate the queue separately. Neither stand command below applies.
With a record, confirm the same stand with `pnpm stand status --id <stand-id> --diagnostics`.
For an uncertain result, [check the approval conditions](#use-standing-approval-for-your-own-build).
The following stand commands require their own authority.
If the same owner exited and left its lease, use `pnpm stand recover --id <stand-id>`.
With the lease released, use `pnpm stand down --id <stand-id>` only to stop the verified stand.
After a lost terminal, check whether `.amcore/stands/<stand-id>/lease/owner.json`
remains in that checkout. Its presence alone does not establish that the owner
has exited. Recovery checks the owner before it proceeds.
Both paths preserve data by default. Mobile recovery can start the preview again.
See [managed stand recovery](local-stands.md#target-and-cleanup-safety) for cleanup and
[mobile preview](local-stands.md#review-a-preview-from-a-phone-on-the-same-wi-fi) for restart.

If the queue row has no stand ID, identify the operation from its command and
checkout before choosing a recovery action. If you cannot confirm the link,
leave the stands as they are. Docker builds can continue after
their CLI exits. If you know the original builder and build ID, inspect the
build in its Docker context:

```sh
docker buildx history inspect --builder <builder> <build-id>
```

Use the result for diagnosis. Missing history and an error or cancellation
status cannot establish that image publication stopped.

### Use standing approval for your own build

An owner can delegate the queue decision once across their AMCore checkouts
and forks. The owner records the scope and accepted risks in the private file
`~/.amcore/queue-approval.md` outside the repositories. Only the owner can
grant, narrow or withdraw this permission. Removing the file withdraws it.
Agents read it. The CLI never treats the file as proof or releases slots on its own.

After your managed stand build fails, check the queue immediately. Only the
assigned agent who ran the build can use this procedure. A waiting team reports
the blocker to that agent. It cannot release another team's operation.

1. Check the current owner instruction and the private file. Confirm that the
   assignment and checkout are covered. Respect any later restriction.
   The owner must accept residual load, a late local image and admission of
   any next command under the usual queue rules.
2. Identify the failure from your original command and logs. Verify the Docker
   engine, source, generated image names and planned destinations. Allow only your
   isolated project's local images. Exclude external writes, shared targets,
   known conflicts, mixed operations and arbitrary `--docker` commands.
3. Match `pnpm resources` to your project's stand checkout and stand ID.
   Check only the relevant fields of `.amcore/stands/<stand-id>/manifest.json`
   there. Never print the file or its secrets. In `pnpm resources inspect <operation-id>`,
   compare `Stand checkout`, `Stand`, `Stand UUID` and `Stand attempt` with
   `worktree`, `id`, `uuid` and `attempt` of your original allocation. A saved success
   follows [normal recovery](#recover-after-an-interruption) within existing
   authority. For an uncertain result require exactly one `pending` build.
   Its `operation` must match the queue ID. Match `Build attempt` to that
   build's `invocation`, not the stand's `attempt`.
4. Immediately before acting, recheck permission, the same link and
   `pnpm resources inspect <operation-id>`. Require `recovering`,
   `Pending Docker attempts: 1`, no active owner and no live groups.
   Timeouts, missing processes or cancellation alone never justify release.
5. Record the evidence and both IDs privately. Run the [queue release command](#accept-queue-risk)
   once with the specific cause and approval basis. No further owner reply is
   needed. Verify the release message and `pnpm resources`. Record the outcome
   and notify the owner. If the command fails, check state before any further action.

If any check fails or evidence is missing, keep the protection. Immediately report
the project, operation ID, cause or missing fact, responsible party and required action.
Standing approval never covers another build, `recover`, `down`, `purge`,
`closeout`, `--accept-unresolved-build` or deleting data.
Never try cleanup to test eligibility. It can remove data before reporting a failure.

### Accept queue risk

The owner can accept an uncertain Docker result for one operation.
An agent may act only under [verified standing approval](#use-standing-approval-for-your-own-build)
or explicit approval for that operation. This releases the entire operation.
The CLI does not verify the build link or require exactly one pending attempt.
Replace the ID and example reason with the real ID, cause and approval basis.
Use at least 10 characters. Never put secrets in the reason.

```sh
pnpm resources resolve <operation-id> --accept-uncertain-docker "RUN failed in my isolated local build. Standing owner approval for this checkout."
```

This command includes the reason in local history. It checks that the owner
and registered process groups have exited. The Docker outcome can still be
uncertain when the command releases the slot. Stand records and Docker
resources keep their own lifecycles. A missing stand lock cannot release this slot.
Accepting the queue risk does not authorize stand cleanup with an unconfirmed
build. That [separate decision](local-stands.md#built-images-and-unresolved-builds)
also requires the owner.

The Redis integration tests in the web package use disposable Testcontainers.
Their assertion failures exit the queue like other test failures. Testcontainers
manages the Redis containers through the test cleanup hooks and its reaper.

### Recover a stale group number

The queue drops absent groups in batches and at normal command exit. A group
number can still be reused before the queue checks it. An older checkout can
also leave more numbers in the same queue. Status counts the recorded group numbers that are present. Presence alone does not establish process ownership.

1. Find the operation ID with `pnpm resources`. Run
   `pnpm resources inspect <ID>` to list its recorded group numbers and see
   whether the recorded owner is absent or has retired. Compare the operation
   log with the current group members. On macOS or Linux, inspect PID, PGID,
   parent PID and start time with `ps -axo pid,pgid,ppid,lstart,args`.
2. Select only groups you can independently verify no longer contain the
   original work. For example, a completed test log and process inspection
   can show that all current members belong to a different workload that
   started after the test and its children finished. If only the leader
   exited, a child may still be running. If you cannot verify a group or the
   original owner, leave the operation in the queue.
3. Preview the selected groups, then copy the displayed snapshot. Replace
   `<ID>`, `<PGID>` and `<SNAPSHOT>`. You can list multiple group numbers.
   Provide a reason of at least 10 characters. Preview and recovery inspect
   only the operation you select. The snapshot checks for changes to the queue
   record and presence results. Verify process ownership independently.

   ```sh
   pnpm resources inspect <ID> <PGID>
   pnpm resources recover <ID> <SNAPSHOT> --confirm-inactive "Verified the original work ended and the group belongs to another task" <PGID>
   ```

4. If the operation changed, start again with a fresh preview and verify
   the evidence again. Recovery refuses a present owner or denied access
   to a selected group. It leaves other live groups in the queue and sends
   no termination signals. If recovery reports an unconfirmed Docker
   outcome, follow the separate Docker procedure above.

## Update a fork

[Update from upstream](updating-a-fork.md) to bring in the queue commands and
their callers together. Run `pnpm resources` in the updated fork and in another
updated working copy. To check the shared queue, start a heavy command in each
copy with the default limit. The second appears as waiting.

A fork without the queue code continues to run its commands independently.
The same owner's [standing approval](#use-standing-approval-for-your-own-build)
can cover updated forks under that OS account. Preserve the recovery link
in the fork's agent instructions. Updating code never grants permission to
a different owner. If the checkout lacks the required checks, keep the slot.
When a tool reports a newer queue protocol, update that checkout before
running heavy commands. Keep using the same user directory.
