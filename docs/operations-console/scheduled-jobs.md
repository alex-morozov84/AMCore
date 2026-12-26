# Scheduled jobs

[Operations Console](README.md) → Scheduled jobs

Use Scheduled jobs to inspect recorded results and freshness of periodic work,
such as cleanup, GeoIP updates and recovery passes. The screen reports evidence;
it does not prove that a worker is still running. Queues and commands are on
[Background work](background-work.md).

Console access requires a current personal platform `SUPER_ADMIN` session under
the [current MFA protocol](../auth/mfa-foundation.md). API keys cannot read this
screen, and an organization role does not grant access. The page is at
`/admin/scheduled-jobs` in path mode and at `/scheduled-jobs` on the Console host,
with several served languages a locale prefix comes first (for example
`/en/admin/scheduled-jobs`); with one language there is none. The screen only
reads: it has no button that starts, stops or edits a job.

A link from Overview uses `?focus=<job>` to focus the matching job name. It does
not expand history or start a run. An invalid or disappeared selection has an
explanation above the current list; ordinary refresh does not repeat the focus.

## What you see

One row per job (one card per job on a narrow screen). Above the rows, **Data as
of** is the time of the latest successful read. **Refresh** requests a new read;
**Auto-refresh**, when enabled, reads every30 seconds while the tab is visible,
online and outside the shared cooldown. Both honor Retry-After and neither
starts or changes a job.

| Column           | What it tells you                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Job**          | The name and a one-line purpose. A job added by your own code without a translation shows its id.                     |
| **Schedule**     | When it runs: a recognized phrase or the raw cron expression. Daily clock-time schedules show the reported time zone. |
| **Last result**  | The recorded outcome, or a daily run whose end has not been recorded.                                                 |
| **Freshness**    | Whether a successful run has happened when one was due.                                                               |
| **Last success** | When the last successful run started, in the display time zone of the header.                                         |
| **Took**         | How long the latest finished run took.                                                                                |

Notes under a row explain why it looks the way it does. Jobs that run every
few seconds show only their latest completed pass; a footnote says their current
run is not tracked.

### Read result and freshness separately

They answer different questions, so a job can show both **Partly done** and
**Overdue**.

| Last result             | Meaning                                                                                                                             |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Success**             | The run finished and did its work. Doing nothing because nothing was due also counts.                                               |
| **Partly done**         | The run reached its end but some steps failed. The note names them. A partly done run does not count as a success.                  |
| **Failed**              | The run stopped with an error, or every one of its steps failed. The note gives a short reason, never an error message.             |
| **Running**             | A daily job's run started less than 30 minutes ago and has not finished.                                                            |
| **Result not recorded** | A run started, but nobody recorded its end within 30 minutes. The worker may have stopped. This is not a failure and not a success. |
| **No runs yet**         | No run has been recorded since a worker first reported the job.                                                                     |

| Freshness      | Meaning                                                                                                                                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **On time**    | A success has been recorded for the latest due time, or the next one is not due yet.                                                                                                                           |
| **Overdue**    | No success was recorded by the time one was due plus a grace period (30 minutes for daily jobs). For frequent jobs, no successful completed pass within the configured threshold: max(10 × period, 5 minutes). |
| **Not known**  | Freshness cannot be established: for example, no worker configuration or no usable due time is available. An enabled job can still have an earlier success.                                                    |
| **Turned off** | A worker reported the job as turned off by configuration, for example GeoIP when `GEOIP_ENABLED` is `false`. The note says why.                                                                                |

A frequent job with a 5-minute period has a 50-minute threshold. Before its
first success, the threshold starts at its first recorded worker report.
**On time** during that interval does not prove that a pass completed.

**Overdue** means no fresh confirmation was recorded. It can sit beside a last result
of **Success**: that success is older than the one that was due. It does not prove the
job stopped: a pass that takes unusually long also shows it.

When freshness is **Not known**, do not assume an overdue run or a stopped worker.
Check the row's configuration and observation notes. Overview shows this as a
missing confirmation, including when the last recorded result was successful.
It never invents an expected completion time.

A **skipped** run appears as a note (**Last skipped run: …**) only when it is newer
than the result shown. It never makes a job look fresh. The reasons are: the lock
service could not be reached, the process was not ready, the process was shutting
down, or all workers were busy. A replica that lost the race for a nightly job's
lock is normal and is not recorded.

## Run history

Daily jobs have **Run history**. Open it to see up to the latest 20 runs with their
start, end, duration, result and what the run counted (for example _expired
sessions: 12_). An open history is refreshed together with the page; if that fails,
it keeps the older runs and says when they were read. If the server asks the
page to wait (HTTP 429 with Retry-After), the history is not read again before that time,
not even by closing and opening it, and says **Available in N seconds**. The backend
retains at most30 finished runs per job, none older than30 days when trimming runs,
and a few unfinished ones; this page displays at most20. Old runs are
removed when that job records its next run, so a job that no longer runs keeps its
last rows. Jobs that run every few seconds have no history: their row is a summary of
the latest completed pass.

## What to do

When an enabled job shows **Not known** freshness, inspect its configuration and
observation notes first. An earlier success does not establish a new deadline.
If the notes give no cause, ask the service operator to check worker configuration
and result recording, using the job name and observation times. Refresh after that
investigation; do not assume the job stopped or start recovery based on this state alone.

1. **Overdue, last result Failed or Partly done.** The job ran without full
   success. Some work may already have committed. For a failed invitation cleanup bucket,
   the count shows confirmed deletions. The rest of the outcome may be unknown.
   Read the note and history,
   then search the worker logs around the run time.
2. **Overdue without a recent full success.** No success was recorded
   in time. This does not prove the job did not run. Check, in this order: that a
   worker process is running (see the process roles in
   [Deployment](../operations/deployment.md)); that it can reach the database; whether
   an earlier run is still working; and
   whether the row's note says observations were lost, which means results could not
   be written. Search the worker logs around the due time before you conclude that
   it did not start.
3. **Result not recorded.** Check worker restarts, lost observations and the actual
   task state around the start time. A singleton lock expires after its configured
   TTL; expiry does not stop the old task or prove that another replica cannot
   overlap it. Do not infer safe replay from a missing result.
4. **No worker has reported these jobs yet** (banner, shown only when no job has any
   report; a job that reported once keeps its row and shows no banner). Start a worker, or check
   its database connection. Also check `DATABASE_POOL_MAX`: with a pool of one a
   worker records nothing, not even its first report, so a new installation stays
   in this state until the pool is at least two. The page shows the jobs of the code catalogue, so the
   absence of worker evidence does not remove the catalogue rows.
5. **Turned off.** The job is switched off by configuration. Change the setting
   in the [environment](../operations/geoip-setup.md) if it should run.

## What this page does not tell you

- It does not start, retry or schedule anything. Manual runs are not part of this
  screen; the `POST /admin/cleanup` operation is separate and is not recorded as
  a scheduled run.
- It reports what workers recorded. If several replicas run a job, a success on
  any replica counts; the page does not show each replica.
- It does not promise that a job will run again.
- Cleanup and retention results count rows, not outcomes for users. Whether a
  notification was delivered or an AI run finished is on
  [Background work](background-work.md).
- The GeoIP database update records only its scheduled run. The startup attempt
  and the operator command are not recorded.

## When the database is slow or small

Workers record results in the background. A job does not wait for the database to
start or to finish, so a slow or unreachable database can delay or lose a record
but does not hold a job at its start or end. A worker writes only when the
connection pool has an idle slot or can open one without existing waiters.
The admitted write still consumes shared capacity; with a small pool, a hung
write can slow business work even though result recording is asynchronous.
After repeated failed writes a worker keeps only failures and partly done runs
for five minutes. The row's note says when observations were lost under load.
Recording needs a database pool of at least two connections
(`DATABASE_POOL_MAX`); with a pool of one it is switched off. Existing records
stay and age normally: a job that last succeeded before the change keeps that
success and becomes **Overdue** when its next success is due, because nothing newer
can be recorded. A read failure of this page shows an error, never an empty
list.

Each job's schedule time zone is the one the worker's process uses (GeoIP is
always UTC). The [account time choice](README.md#display-time-zone) changes only how dates on this page
are displayed.

## For developers

To make your own periodic job appear here, register it once. See
[Scheduled jobs for developers](../backend/scheduled-jobs.md). The Console adds no
page, API or permission for it.
