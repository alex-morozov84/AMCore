# Extract fields from saved private photos without a chat

Use this example when one background request should propose values for a person
to review. For a transcript, assistant tools or approvals use [runs](runs.md).
A run owns a conversation and may call a provider again after a timeout.
A product can instead own the decision to send once and use `ModelGateway.generateObject`.

## Run the example locally

Use a checkout with [dependencies installed](../../CONTRIBUTING.md) and Docker running.
From the repository root run these commands in order.

```sh
node scripts/api-e2e-ci.mjs --prepare
pnpm --filter api test:e2e --runTestsByPath test/ai-photo-extraction.e2e-spec.ts
```

The [test](../../apps/api/test/ai-photo-extraction.e2e-spec.ts) uses disposable
PostgreSQL and Redis, private synthetic PNGs, a real gateway and an Anthropic SDK
adapter with a local fake response. No key, live provider, chat, seed command or
product database is needed. The text-only mock cannot exercise this combination.

Both commands must exit successfully. With the default output directory, check
`.amcore/api-e2e-results/focused/report.json` for `success: true`, the test path
and `clean: true`. The assertions check this sequence.

```text
two photos -> one request -> unknown year -> person selects 2020
one photo  -> new request -> proposed 2021 -> saved year still 2020
```

The example verifies the request body, schema, accounting and recovery. It drives
the worker method directly, including two competing instances. It does not start
a production timer or measure recognition accuracy. For real evaluation first
agree on the provider, data handling, sample, cost ceiling and acceptance criteria.
Compare one and two views of the same labeled objects. Measure invalid structure,
wrong guesses, unknowns, invented values on hidden fields, latency and cost separately.

For an [OpenAI preview](../operations/stand-openai.md#connect-a-product-action),
adapt the example's Anthropic policy in the fork. Check the selected OpenAI
model and current preview permission in the API. Save the permission ID with
the confirmed action and pass it to the worker gateway alongside the existing
`beforeDispatch` check. Keep the action key separate for deduplication.

## Adapt the example

1. **Keep the data in your product.** Map the [example tables](../../apps/api/recipes/ai/photo-analysis.sql)
   to your domain and add a product migration. Keep original uploads independent
   of analysis. Use [private derivatives](../media/private-photos.md) decoded,
   resized and stripped of metadata by trusted code. Check visible content too.
   For this example the product stores up to two ready PNGs per item. Each
   manifest entry contains a unique ID, SHA-256 digest, byte count, width and height.
   Write immutable private objects at `photo-demo/{id}/{digest}.png`. Never accept
   storage keys or URLs from the requester. The example limits each side to 768
   pixels, each file to 512 KiB and both together to 768 KiB. Budget for decoded
   pixels and base64 at your worker concurrency. Run upload limits do not apply here.
2. **Choose the server policy.** Start with [photo-commands.ts](../../apps/api/recipes/ai/photo-commands.ts).
   Pass an authenticated owner, authorized item, ordered photo IDs, expected previous
   generation and stable action key to `requestAnalysis`. Use a server-selected
   model slug. Import `AiCatalogModule` where resolving the model. Change `policy`
   for your approved provider, model, retention class and limits. Verify the actual
   endpoint and retention terms independently. Require vision and structured output
   together and reserve context for both input and output. A catalog flag alone
   cannot prove native schema support. Test the outgoing schema and image order.
3. **Define the output in worker code.** In [photo-worker.ts](../../apps/api/recipes/ai/photo-worker.ts)
   keep the trusted instruction separate from untrusted image parts. The strict
   schema requires a year but accepts null. Only a normal finish can publish.
   For document photos, replace the year with your own bounded fields, adapt
   validation, storage and confirmation together, and test the new wire schema.
   Apply [output checks](security.md) to strings before storage or display.
   Never execute suggested instructions. Version the policy, instruction and schema
   together. Keep the old implementation until drained or refuse it before sending.
4. **Protect the whole operation.** Use current rights for every read and command.
   Serialize access and transfer revocation, edits, deletion and admission in the
   same lock order (owner quota, item with manifest, analysis). Increment the item
   revision on every edit including photo replacement. Never recycle identities.
   Recheck the entire set after reading and before sending. If one fails, send none.
   Only a committed change from queued to sent authorizes the caller to continue.
   Keep the network outside transactions. The rolling 24-hour limit counts admitted
   actions and keeps older unresolved ones reserved. This is a request limit.
   For a hard money limit, enforce a provider cap or reserve a proven upper cost.
5. **Connect your modules.** Copy adapted code under `apps/api/src/` and fix
   imports. Follow [process roles](../backend/architecture-and-conventions.md#5-register-in-the-correct-process-role).
   Put command endpoints in web and import `AiGatewayModule` only in the worker.
   Use one PhotoWorker per execution slot. Register a [scheduled job](../backend/scheduled-jobs.md)
   in the catalogue. Through `@ScheduledJob` and `ScheduledJobExecutor`, call
   `expire`, select a bounded page of queued unexpired IDs with fewer than three
   reads, then await `run` with the owner, item, action ID and shutdown signal.
   Report the pass outcome explicitly. Waiting and denied work must not be reported
   as completed analysis. Stop new work on shutdown and drain active calls.
   Use the [durable registration](../backend/background-work.md#durable-work-compiled-database-owned-recipe)
   for operator control. Supply safe projections, translations and transactional
   commands through the existing composition. Omit manual retry grants for possible
   sends. Do not call a provider from a control transaction.
6. **Let the person decide.** Read the draft through `review`. Submit only selected
   fields with its ID, generation, revision and a confirmation key. Use the same
   key and values after a lost reply. Resolve a stale draft by reloading the item.
   A later analysis never writes the user's values by itself.

## Recover without another charge

| Situation | Safe action |
| --- | --- |
| Creation response lost | Repeat the same key with the same ordered IDs and previous generation. A different input conflicts. A new key cannot bypass active or unresolved work. |
| Preparation interrupted | Retry only bounded reads while queued. After expiry run `expire`. If admission commit was uncertain, read the primary database before acting. |
| Sent, timeout, 429 or worker lost | Treat sent as possibly dispatched. Expire an abandoned send to unknown. Never reset it, release the reservation or issue a replacement request. Check provider evidence by time, profile and usage. Keep unknown if inconclusive. Honor Retry-After. A non-relative hint blocks the example account pending review. |
| Ledger or commit failed | Read the action and linked ledger ID. With the original trusted observation still available, repeat only `settle`. Without it, an empty ledger proves nothing. An observation after expiry can complete accounting only. |
| User cancelled | Before admission this prevents sending. After admission the remote request may finish and cost money. A cancelled action cannot publish. Keep admission evidence even after deleting the item. |
| Response rejected | Record any observed usage once. Keep the photos. Start a new paid action only after the outcome is known and the user explicitly requests it with the current generation. |

Use [transactional accounting](providers.md#record-usage-with-a-product-result)
only with the action lock and stored ledger ID. Retain safe reconciliation metadata.
Never log inputs, model output, keys, raw exceptions or storage paths.

## After a starter update

[Integrate the release](../operations/updating-a-fork.md). Gateway and ledger fixes
arrive with the core. Compare the recipe and its tests against your adapted copy
manually, especially admission and recovery. Verify old action keys and unresolved
reservations survive. Run your own concurrent-worker and lost-reply tests.
Verify a real scheduled tick processes a fixture exactly once in worker and all,
never in web. Check that removing the registration makes that check fail.
