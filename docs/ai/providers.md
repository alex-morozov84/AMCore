# AI Providers and Models

AMCore uses a DB-backed provider/model catalog plus env-based credentials. The
catalog is seeded so a fresh fork sees the intended shape without storing any
secret in the database.

Configure providers and models through seed data or explicit Prisma/data
migrations. The assistant registry manages assistant versions.

[Use OpenAI on one local preview](../operations/stand-openai.md). The worker can use a separate local key without changing the catalog default.

## Seeded Catalog

`pnpm --filter api db:seed` seeds:

- `mock` — enabled, key-less, deterministic dev/test provider.
- `anthropic` — enabled; `claude-default` is the default model and is gated on
  `ANTHROPIC_API_KEY`.
- `openai`, `openrouter`, `local-openai-compatible`, `yandex-ai-studio` —
  disabled examples showing how to wire each family.

## Credential Mapping

| Provider type       | Credential env var             | Notes                                                                 |
| ------------------- | ------------------------------ | --------------------------------------------------------------------- |
| `ANTHROPIC`         | `ANTHROPIC_API_KEY`            | Seeded default; `claude-default` includes text/tools/vision/pdf.      |
| `OPENAI`            | `OPENAI_API_KEY`               | OpenAI-compatible adapter with code-owned base URL.                   |
| `OPENROUTER`        | `OPENROUTER_API_KEY`           | OpenRouter base URL is code-owned.                                    |
| `OPENAI_COMPATIBLE` | `AI_OPENAI_COMPATIBLE_API_KEY` | Use for a custom compatible endpoint; this type may use DB `baseUrl`. |
| `YANDEX_AI_STUDIO`  | `YANDEX_API_KEY`               | Uses Yandex API-key auth and folder-style model ids.                  |
| `MOCK`              | none                           | Deterministic fallback; text/tool-only.                               |

The DB row stores a logical `credentialSlot`, not an env var name. Code maps that
slot to a fixed env key for the provider type.

## Add or Change a Model

When adding a model row:

- choose a stable public `slug` (`claude-default`, `gpt-default`, `local-model`);
- store the provider's real model identifier in `providerModelName`;
- set only true capabilities (`text`, `tools`, `structured_output`, `vision`,
  `pdf`, etc.);
- enable the provider and model only with matching deployment configuration.
  In an isolated [OpenAI preview](../operations/stand-openai.md), use a local
  catalog fixture and worker permission instead of an environment key. Keep
  that fixture out of production seeds;
- mark at most one usable model as `isDefault` for the intended default path.

Models are selected by slug. A bound assistant's `modelSelection` is
credential-gated: AMCore tries the primary slug, then fallbacks, and uses the
first enabled + credentialed candidate.

## Add a New Provider Family

Use a built-in family for a new compatible endpoint/model whenever possible.
A new family is a code-bound enum/adapter extension, not a runtime plugin. Complete
all of these registrations together:

1. Add the Prisma `AiProviderType` member and migration; regenerate the client.
   Add its lowercase wire value in shared `AI_PROVIDER_TYPES` and the corresponding
   schema/inventory tests so catalogue DTOs and OpenAPI agree.
2. Implement `AiProviderAdapter` under
   [`gateway/providers/`](../../apps/api/src/infrastructure/ai/gateway/providers/).
   Declare `supportedTypes`, normalize text/structured/tool requests and multimodal
   support, and register the adapter in `AiGatewayModule`'s `AI_PROVIDER_ADAPTERS`
   factory. Tool descriptors contain no executor: the SDK must never auto-execute.
3. Extend the fixed `AI_CREDENTIAL_ALLOWLIST` in `credential-resolver.ts`. Add a
   typed variable in `env/schema/ai.env.ts`, document it in `.env.example`, and
   pass it to the worker/all service in `docker-compose.yml`. A database slot is
   a logical identity, never an arbitrary environment-variable lookup. If adding
   a slot beyond `default`, extend executable-descriptor validation explicitly.
4. Define endpoint policy and executable binding in `ai-execution-descriptor.ts`
   and the adapter. Built-in families use code-owned endpoints and ignore DB
   `baseUrl`. A genuinely custom compatible endpoint uses canonical URL/hash
   binding and redirect refusal. Test that no credential reaches a replacement
   host, redirect or arbitrary DB URL. Deployment egress/DNS policy remains required.
5. Seed provider/model rows through `seed-ai-catalog.ts`: truthful capabilities,
   context/output limits, provider wire model, logical slot, and enabled/default
   choices. Verify selection, frozen snapshot creation, live primary permission
   checks and identity changes; do not replace a run's model by matching its slug.
6. Map failures to bounded `AiGatewayException` codes, including retryability,
   cancellation and provider retry delay. Forward timeout/abort without automatic
   SDK retries that would duplicate unobserved calls. Never expose provider bodies,
   credentials, prompts or SDK causes in logs or public exception details.
7. Produce content-free `AiProviderReceipt` evidence before host output/structured
   validation can fail. Normalize reported/partial/unavailable/estimated usage
   without fabricating counters. Durable runs settle observed spend and their
   guarded outcome atomically even when cancellation or output refusal wins.
8. Extend bounded metric family labels in `MetricsService` and any family
   mapping; do not label by catalogue slug, endpoint, user/run ID or content.
   Update this guide's credential table, public feature discovery and OpenAPI
   schemas when the family becomes available.

The supported conformance entry point is
[`ai-provider-extension-contracts.e2e-spec.ts`](../../apps/api/test/ai-provider-extension-contracts.e2e-spec.ts).
It uses the actual provider list seam, primary PostgreSQL catalogue and installed
SDK adapters with fake fetch; it verifies frozen wire identity, live secret
rotation, revocation-before-fetch, slot refusal and bounded accounting. Extend it
for a new family rather than only mocking an adapter's return value. Also keep the receipt, endpoint, cache-degradation and shutdown coverage:

```bash
pnpm --filter api test:e2e --runTestsByPath \
  test/ai-provider-extension-contracts.e2e-spec.ts \
  test/ai-provider-receipt.e2e-spec.ts \
  test/ai-gateway-consistency.e2e-spec.ts
```

## Runtime Behavior

- The web role never calls providers.
- The worker resolves the frozen model snapshot for each run.
- Gateway errors are normalized to bounded codes with retryability.
- Direct gateway usage writes are best-effort; durable runs settle usage atomically
  with their guarded outcome. Both are content-free.
- Metrics never label by model slug, user id, run id, prompt, response, or
  credential.

## Frozen execution and live permission

New runs persist a strict version-1 executable descriptor: model/provider row IDs,
original diagnostic slugs, wire model name, capabilities, context/output limits,
logical credential slot and endpoint binding. Editing a name, capability or limit
on those same rows affects future runs. Existing runs retain their frozen values.
Deleting/recreating a row under the same slug, reassigning its provider or changing
the provider family, slot or compatible endpoint refuses the existing run with
`model_binding_changed`; it cannot silently execute as a replacement model.

Before every call the gateway reads enabled model/provider identity from primary
Postgres. The worker then checks the lease, conversation ownership, stop causes
and current assistant binding/enabled state under its final admission guard.
These are admission checks, not a guarantee that an operator mutation can recall
an already-admitted request. For ordinary runs the adapter resolves the current
secret only after admission. You can rotate a secret in the same allowed slot.
For a [managed OpenAI preview](../operations/stand-openai.md), the gateway
checks the worker file before product admission and checks it again with the
same permission ID before dispatch.

Built-in families ignore DB `baseUrl`. Custom compatible endpoints require HTTPS,
or HTTP at the literal loopback hosts `localhost`, `127.0.0.1`, `[::1]` for local
services. URLs are bounded to 2048 characters and reject credentials, whitespace,
query strings and fragments; redirects fail rather than forwarding the secret.
The descriptor stores a SHA-256 binding of the canonical URL, never the URL itself.
An endpoint hash is an identity check, not a substitute for deployment egress/DNS
policy. Adding another credential slot requires a code-owned allowlist extension.

## Bounded catalogue degradation

Redis remains an optimization. Per process, at most four issued cache commands
are outstanding; each caller waits at most 250 ms, with a 1 s cooldown and one
probe. An already-issued command retains its permit until its actual promise
settles. Cache data is bounded to 1 MiB/1024 models. Flat PG loading reads at most
1025 rows to detect overflow without an unbounded provider include.

Fallback has one physical PG load, 64 detachable waiters, a 2 s caller budget,
at most one new start per second and 1 s reuse of a healthy result. A caller's
exhausted selection budget or catalogue overflow returns HTTP 503 with
`catalogue_unavailable`, without dispatching a provider request. A caller's
abort never cancels another waiter. The loader stops starting queries and cache fills when no waiters remain,
when invalidated, or during shutdown. A generation token captured
before loading and Redis Lua compare-and-set prevent an old fill from undoing a
successful invalidation. Failed cross-process invalidation retains ordinary soft
TTL staleness; fresh primary execution permission still applies.

A Prisma timeout does not prove pool acquisition, BEGIN or cleanup finished.
The private adapter-bound client releases the load only after acknowledged terminal
SQL, driver release and logical settlement. Unknown physical completion quarantines
that capability until process restart; it does not repeatedly start new loads after
cooldown. See [deployment](../operations/deployment.md#graceful-shutdown).

## Schema-validated structured results

The application-owned `ModelGateway.generateObject(request, schema)` capability uses
the public AI SDK `generateText` with `Output.object`. SDK types stay inside the adapter.
The successful result type is `AiObjectResult<Exclude<T, null | undefined>>`.
The entire validated result must be present: root `null` and `undefined` produce
non-retryable `output_validation_failed`.
Nullable and optional fields inside a result remain governed by its schema. Non-nullish
branches of nullable schemas, supported unions, arrays and transforms remain supported.
A nullable schema is not rejected merely because one branch permits root null.

Provider observation precedes structured validation/result access. Available usage and
receipt survive rejected output; durable finalization records authoritative spend once.
Content filtering, caller cancellation and provider timeout retain distinct bounded errors.
Finite asynchronous schema validation must settle before the call completes; an expired
deadline or caller abort cannot become a successful result after validation finishes.
There is no promise that arbitrary never-settling user validation can be stopped.

Both text and structured generation permit one SDK step with SDK retries disabled.
AMCore owns tools, approvals, durable retry/replay and unknown-effect recovery.
No deprecated SDK object-generation fallback or hidden schema wrapper is selected.
The Anthropic factory passes the fixed public `baseURL` explicitly; ambient
`ANTHROPIC_BASE_URL` and catalogue `baseUrl` cannot replace that endpoint.
Injected credentials and redirect refusal remain mandatory.

## Record usage with a product result

Direct calls use `AiUsageLedgerService.record` by default. Storage failures are
logged and do not fail the call. The assistant run loop owns its own transaction.

For a [product-owned action](photo-analysis.md), import `AiGatewayModule` only in
the worker. Set `recordUsage: false` only when you own settlement. Capture
`result.usage` or read `providerReceipt(error)?.usage` from the original error
before serialization. Lock the action in your product transaction and check for
an existing ledger ID. Call `AiUsageLedgerService.recordTx(tx, input)` with
the model slug, observed usage and attribution context. Store the returned ID
with the outcome. Omit run and conversation IDs when neither exists.

An insert error aborts the transaction. Retry only local settlement with the same
observation. The caller prevents duplicate writes. The service does not check
product permissions, deduplicate observations or enforce a money limit.

For `OPENAI`, the adapter maps the output cap to
[`max_completion_tokens`](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create).
Reasoning tokens share this cap. OpenRouter, Yandex and generic compatible
endpoints retain `max_tokens`. Choose a cap within the model limit.
