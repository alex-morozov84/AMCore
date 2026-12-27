# AI Conversations and Runs

AI conversations are owner-scoped durable transcripts. A run is one user turn
plus the worker execution that produces an assistant turn, parks for approval, or
terminates with a bounded reason. Postgres owns run state. Only the current
worker lease allows execution writes.

## Create a Conversation and Run

Set `API_BASE` to your API URL including `/api/v1` (for example,
`http://localhost:5002/api/v1` if your API listens on port 5002).
Use an authenticated test user. Set `USER_JWT` in your shell without logging it.

```bash
CONV_ID=$(
  set -o pipefail
  curl -fsS -X POST "${API_BASE}/ai/conversations" \
    -H "Authorization: Bearer ${USER_JWT}" \
    -H 'Content-Type: application/json' \
    -d '{"title":"Support question"}' | jq -er '.id | strings | select(length > 0)'
) &&

RUN_ID=$(
  set -o pipefail
  curl -fsS -X POST "${API_BASE}/ai/runs" \
    -H "Authorization: Bearer ${USER_JWT}" \
    -H 'Content-Type: application/json' \
    --data-binary @- <<JSON | jq -er '.id | strings | select(length > 0)'
{
  "conversationId": "$CONV_ID",
  "inputParts": [{ "type": "text", "text": "Summarize my options." }],
  "idempotencyKey": "demo-001"
}
JSON
)
```

Fetch status and transcript only after the block succeeds. If either request
fails or an ID is missing, check accessible state before repeating a create
request whose outcome is unclear.

```bash
curl -fsS "${API_BASE}/ai/runs/$RUN_ID" -H "Authorization: Bearer ${USER_JWT}"
curl -fsS "${API_BASE}/ai/conversations/$CONV_ID/messages" -H "Authorization: Bearer ${USER_JWT}"
```

`inputParts` is always a structured array. Text uses:

```json
[{ "type": "text", "text": "Hello" }]
```

Multimodal input uses `artifact_ref`; see [Artifacts](./artifacts.md).

A creation key prevents duplicate runs. A retryable provider timeout or expired
lease can still lead to another paid call within a run. For one admission per
action see [background photo analysis](photo-analysis.md#recover-without-another-charge).

## Idempotent Creation

Send an `idempotencyKey` (up to the schema limit) when a client may retry a
create — a lost response, a double click, a queue redelivery. The key is scoped
to the conversation.

The first three rows apply when the conversation still admits AI runs.

| Request | Result |
| --- | --- |
| New key | A new run is queued if its input passes validation. |
| Same key and same `inputParts` | The original run is returned. Nothing is created, bound or woken. |
| Same key and different `inputParts` | `409 AI_RUN_IDEMPOTENCY_CONFLICT`. |
| Same archived key and input | `410 AI_RUN_ARCHIVED` with bounded archived identity. |

"Same input" means the same ordered `inputParts`, including artifact IDs.
Object key order does not matter. For an admitted replay, the comparison does
not depend on the current model, assistant or artifact bindings.

The API checks an archived key before checking conversation admission. A
matching archived request returns `410` even after human takeover or closure.
Different input under that archived key returns `409` without archived details.
For a run that still exists, a human-controlled or closed conversation returns
an admission conflict (`409`) before the API looks up the existing run.

If the create response is lost, keep the original key and input. If admission
changed, check the conversation and any known run that you can access.
Keep the original key when investigating an admission conflict.

## Operator run control

The `ai-run-executions` registration reads database-owned runs. The `ai-runs`
queue still carries wake signals only. An audited pause stops **new claims**
after it commits. Active model calls and tools may finish. Recovery, deadlines
and approval expiry continue. Resume relies on ordinary database polling; it
does not require a Redis wake signal. These controls remain available through
the backend API when the optional Console frontend is disabled.

A SUPER_ADMIN may request cancellation through the common audited command. A
queued run becomes `cancelled`; a waiting approval is voided. A running run first
shows a cancellation request and stays `running` until the worker settles it.
The command receipt records the request, not a guaranteed terminal result.

Manual retry creates at most one **new linked run** for a failed source. The
source remains terminal. Eligible sources have a complete transient attempt
history ending in `provider_timeout` or `provider_unavailable`, no tool,
approval or assistant output, and a valid text-only original input. Current
owner, conversation control, assistant/model binding, credentials, deadline and
provider floor are checked again. A child has `maxAttempts=1` and a new
`AI_RUN_DEADLINE_MS` lifetime. It can still make several model calls and execute
tools within its normal bounded loop. Provider billing may repeat. A child
cannot receive another manual retry. Inputs containing `artifact_ref` are refused.

`GET /ai/runs/:id` exposes `retryOfRunId`, `retriedByRunId` and `operatorRetry`.
The transcript retains one original USER message. An assistant message from the
child carries `operatorRetryOfRunId` and `originRunId`; ordinary messages use
`null` lineage. A headless client can display this in English as “Operator
retry of run {id}” and in Russian as “Повтор оператором запуска {id}”. It must
use the existing transcript authorization and never invent a second USER turn.

Cleanup has a narrow 30-day floor from `finishedAt`. It archives only cancelled
or expired runs that never started execution and have no protected relations.
It retains the USER input, idempotency identity, audit and an immutable
tombstone. `GET` and cancel of an owned archived run return `410
AI_RUN_ARCHIVED` with only `id`, `conversationId`, `terminalStatus`, `finishedAt`
and `archivedAt` in `details`; the SSE endpoint does so before stream headers.
The run list omits tombstones. Transcript messages retain `originRunId` and set
`originArchived=true`. A deleted conversation also deletes its tombstone and
input; future message retention must preserve their deduplication relationship.

## Run Lifecycle

```text
queued → running → completed
   ↑        ├→ waiting_approval → queued → running …
   │        ├→ queued           (a retry, with backoff)
   │        ├→ failed
   │        ├→ cancelled
   │        └→ expired
   └────────┘
```

Terminal states are `completed`, `failed`, `cancelled` and `expired`. A stopped or
failed run carries a bounded `terminalReasonCode`; a completed run has no terminal
reason. Failures also carry an `errorCode`. Neither code contains prompt text,
provider output or tool data.

Key behavior:

- The selected executable model is frozen into a versioned run descriptor at creation
  time; identity and enabled state are checked live before each call (see [Providers](./providers.md#frozen-execution-and-live-permission)).
- The worker owns provider calls, retries, lease recovery, the final transcript
  write and the usage ledger write.
- A run executes in one or more **attempts** (see below). A parked run that is
  approved resumes in a new attempt.
- Provider calls may repeat after a crash. An interrupted read-only tool may also
  repeat; a side-effecting tool stops on uncertainty. Run transitions and tool
  result application are atomic, and one requested tool action has one durable
  identity (see [Tools and approvals](./tools-and-approvals.md)).

## Cancellation

`POST /ai/runs/:id/cancel` is cooperative and is decided under the run's lock,
so a cancel is never lost to an approval, a park or a worker claim racing it.

| Run is…            | Effect                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `queued`           | Cancelled immediately. An approved tool that never started is skipped and never runs.                       |
| `waiting_approval` | Cancelled immediately; the pending approval is voided and audited.                                          |
| `running`          | The request is recorded (`cancellationRequested: true`); the status stays `running` until the worker stops. |
| terminal           | No-op; the response reports the final status.                                                               |

A recorded request is **not** a terminal state. The worker checks before every
provider call and every tool start, so after a cancel it starts no further model
call and no further tool. It does **not** abort a provider call or tool that is
already in flight: the call finishes (or hits its timeout), its usage and any
tool outcome are still recorded, and the run then ends `cancelled` with no
assistant message. The worst-case delay is the remaining provider or tool
timeout (`AI_REQUEST_TIMEOUT_MS`, `AI_TOOL_EXECUTION_TIMEOUT_MS`).

If several stop causes are visible at once, the first of these wins:
`cancelled_by_user`, `superseded_by_human`, `deadline_exceeded`.

## Run Lifetime (Deadline)

Every run gets a server-side, immutable lifetime: `deadlineAt = createdAt +
AI_RUN_DEADLINE_MS`, computed in the database from the run's own `createdAt`
(application clock skew cannot shift it) (default **48 hours**, range 1 minute – 30 days). The clock
includes queue time, retry backoff and human approval waits; per-call provider
and tool timeouts are separate and shorter. A run past its lifetime ends
`expired` / `deadline_exceeded`; an in-flight provider call is aborted when the
lifetime ends. An approval cannot outlive the run: its expiry is the sooner of
`AI_APPROVAL_TTL_MS` and the remaining lifetime. Runs created before this setting
existed have no deadline.

## Attempts, Retries and Leases

A claim gives the worker a **lease** (10 minutes, renewed by every guarded
write). Each claim also starts a new numbered **attempt** — the run's lease
epoch. Attempts and retries are different things:

- The **retry budget** counts consumed retries only (`maxAttempts` executions per
  run; the default is three). A transient provider failure or a lost lease after
  work may have started consumes one retry. A claim, an approval resume, or a
  lease lost before any provider/tool call started consumes none.
- The **attempt history** is a durable, bounded record: one row per attempt with
  its start, whether any I/O was admitted ("possible start" — not proof a call
  left the process), its end, a bounded outcome (`succeeded`, `retry_scheduled`,
  `failed`, `cancelled`, `expired`, `superseded`, `awaiting_approval`,
  `lease_lost`, `reaped`, `effect_unknown`) and a bounded error code. It never
  contains content. At most 128 attempts are recorded per run: a run that
  reaches the cap is failed `attempts_exhausted` / `attempt_history_exhausted`
  rather than losing history.

## Ownership: Only the Current Worker Writes

Every durable write by the executor of a leased run happens inside one guarded
transaction that:

1. locks the conversation, then the run;
2. verifies the lease (token and epoch) **with the database's current time** and
   refuses an expired lease — a lease is never revived;
3. looks at every stop cause (cancel, human takeover, deadline) together.

A worker that stalled, lost its lease and was replaced therefore writes nothing:
no step, usage row, transcript turn, tool record or terminal state. A cancel,
takeover or deadline seen **while** a provider call or tool was running never
erases what already happened: the call's usage and the tool's outcome are
recorded, no assistant message is written, and the run ends as the stop cause.

Lock order is the same everywhere — conversation, then run, then approval, then
tool records — so approve, cancel, approval expiry, takeover (waiting and queued
runs alike) and the lease reaper cannot deadlock.

## Worker Capacity and Shutdown

Each worker process runs at most **two** AI runs at a time, shared by the queue
wake-up and the recovery poller. This is a per-process limit, not a fleet quota
or a rate limit. A lane claims one run at a time, so a lease starts when work
starts, and a slot is held until the physical provider or tool call has settled
— a call that outlives its timeout keeps its slot.

On shutdown the worker stops starting work, waits up to 15 seconds for in-flight
runs, then seals: late results are discarded without writing and the run is
recovered after its lease expires. After the seal no further database or cache
operation of that run's attempt starts — including the reads inside recovery,
transcript reconstruction and the model-catalog lookup (its Redis read and database
fallback) — and the provider request is not started. Operations already in flight
are allowed to settle; their late results are discarded. See
[Deployment](../operations/deployment.md).

## Status-only SSE

`GET /ai/runs/:id/stream` emits content-free status hints:

```json
{ "eventId": "...", "runId": "...", "status": "completed", "reason": "status_changed" }
```

This is not token streaming. Treat the event as “refetch `GET /ai/runs/:id`”.
Postgres remains the source of truth.

The starter's browser hooks bind reads, commands and stream connections to the
confirmed user/session. Run creation/cancel and stream hints refresh the exact run
and conversation transcript. Cancellation acknowledgment does not wait for those
reads and can still report a running worker. Loaded transcript pages refresh;
new pages still require explicit pagination. See the [frontend composition and
migration contract](../frontend/api-consumption.md#ai--conversations-runs-messages).
No ready AI screen ships; downstream UI composition still needs runtime verification.

Conversation and run endpoint shapes (`/ai/conversations`, `/ai/runs`, the
keyset-paginated list, cancel, and the SSE stream) are in the OpenAPI document at
`/docs`. All are bearer-authenticated and owner-scoped; missing or not-owned
resources return no-leak `404`.

## Terminal Reasons

`terminalReasonCode` is one of a fixed set. The most useful for clients:

| Code                                                                                                           | Meaning                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `cancelled_by_user`                                                                                            | The owner cancelled.                                                                                                           |
| `superseded_by_human`                                                                                          | A human took over the conversation; the bot run was abandoned.                                                                 |
| `deadline_exceeded`                                                                                            | The run lifetime ended.                                                                                                        |
| `attempts_exhausted`                                                                                           | The retry budget (or the attempt history cap) was used up.                                                                     |
| `permanent_failure`                                                                                            | A non-retryable provider or input failure; see `errorCode`.                                                                    |
| `guardrail_input_blocked` / `_input_too_large` / `_output_blocked`                                             | A guardrail refused the turn; a fixed refusal message is written.                                                              |
| `tool_loop_exhausted`, `too_many_tool_calls`, `tool_not_allowed`, `tool_args_invalid`, `tool_execution_failed` | The bounded tool loop stopped on policy or a known tool failure.                                                               |
| `approval_expired`                                                                                             | The approval TTL elapsed.                                                                                                      |
| `tool_effect_unknown`                                                                                          | A side-effecting tool may or may not have taken effect; the run stopped without repeating it.                                  |
| `tool_state_inconsistent`, `action_input_conflict`, `tool_schema_incompatible`                                 | A tool action could not be continued safely. Inspect its recorded outcome; an earlier execution may already have taken effect. |
| `assistant_disabled`                                                                                           | The bound assistant was disabled before the run started.                                                                       |

## Configuration

| Env var                                                           | Purpose                                                         |
| ----------------------------------------------------------------- | --------------------------------------------------------------- |
| `AI_RUN_DEADLINE_MS`                                              | Immutable lifetime of a run from creation (default 48 h).       |
| `AI_REQUEST_TIMEOUT_MS`                                           | Provider-call timeout.                                          |
| `AI_APPROVAL_TTL_MS`                                              | How long a run may wait for approval (see Tools and approvals). |
| `AI_REALTIME_NAMESPACE`                                           | Redis channel namespace for run SSE.                            |
| `AI_REALTIME_HEARTBEAT_MS` / `AI_REALTIME_MAX_STREAM_LIFETIME_MS` | SSE keepalive / hard lifetime.                                  |
| `AI_REALTIME_MAX_PER_USER` / `AI_REALTIME_MAX_CONNECTIONS`        | Per-user/global SSE caps.                                       |
| `AI_REALTIME_QUEUE_DEPTH`                                         | Per-connection write buffer before slow-consumer close.         |

The lease length, worker capacity, retry backoff and attempt-history cap are
starter defaults tuned by code, not environment variables.

## Provider retry restrictions and diagnosis

The SDK makes one request per admitted call (`maxRetries: 0`). A 429/503
`Retry-After` is normalized at the adapter boundary and settled using fresh
Postgres time after acquiring the run locks. Relative seconds start from that
settlement, so lock delay and application clock skew cannot shorten the wait.
HTTP dates use their absolute instant. Zero/past dates allow ordinary jittered
backoff; malformed nonnumeric headers supply no floor. Numeric overflow is
retained as `unknown_until`, never interpreted as permission to retry.

`providerRetryRestriction` is internal durable JSON, separate from `nextAttemptAt`:
the schedule is the later of backoff and the retained provider floor. Automatic
retry supports at most 24 hours. A longer or unknown wait ends with
`provider_retry_after_exceeds_horizon`, retaining evidence rather than clamping
it downward. A floor at/after the deadline expires the run immediately. Restriction
evidence survives retry exhaustion, cancellation, takeover and lease recovery;
visible cancel, takeover and deadline retain their established precedence.

Ordinary execution claims and the due metric share the PG-clock predicate:
only unrestricted or valid due restrictions execute. Future restrictions wait.
Malformed/unknown restrictions on `queued` rows have a separate worker diagnostic
sweep, including rows with no deadline, future schedule or exhausted history.
A pass selects at most 20 candidates, runs no more often than every 30 seconds,
and starts no new diagnostic transaction after its 2 s pass budget. It locks the
conversation then run with SKIP LOCKED, reclassifies under fresh PG time and
terminalizes by CAS without granting a lease or consuming a retry. It preserves
restriction/history, safely closes existing attempts/invocations and adds one
content-free finalization step when the step-number space permits. It performs
no provider/tool I/O and writes no usage or transcript. A malformed restriction
ends with `provider_retry_restriction_invalid`. Pending approvals remain evidence;
a terminal run cannot resume them. They are not promised automatic expiry.

Diagnosis failure is isolated from ordinary main-client recovery: the bounded
`ai.run.diagnosis_unavailable` log event contains no underlying error payload,
and deadline/epoch sweeps and eligible-run drain continue while shutdown authority
permits. An occupied or quarantined diagnosis capability retains its physical
permit; anomalous rows remain ineligible. Unknown physical completion still
requires process restart to restore that capability.

## Usage after refusal

An observed provider response has a private content-free receipt. Local output
blocking and the SDK's `content-filter` finish reason settle one provider step,
one usage row, a canned refusal and the terminal outcome in one guarded
transaction. If a stop wins, spend remains recorded but no assistant turn is
written. Stale/expired leases or a shutdown seal write nothing. A rollback rolls
back the entire settlement; repeated/concurrent finalization cannot double-write.
A provider may complete or bill a call after the local timeout.
The ledger cannot record a response the worker did not observe.

New usage rows use `usageVersion: 2`. Their `providerReportedUsage` has independent
nullable input/output/total counts, `source` (`reported`, `estimated`, `unavailable`)
and `availability` (`complete`, `partial`, `unavailable`). Valid reported zero is
known; missing, negative, fractional, nonfinite or overflowing counts are unknown.
A retained SDK-derived total is marked `totalDerived: true`. Compatibility integer
columns use zero for unknown values, so consumers must read the versioned JSON
before interpreting that zero. Old v1 rows are unchanged. MOCK usage is estimated.
Token metrics increment only available counts, including observed refused responses.
