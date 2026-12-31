# Use an AI provider on one local preview

Use a trusted checkout, local Docker engine and private network. The fork needs
[an action that supports the provider](#connect-a-product-action). A fresh starter
has no photo recognition screen. The default preview has no paid access.

Choose one provider per stand. The examples use `openai`. For Claude,
replace `openai` with `anthropic` in setup and enable. The same names
identify the key files. Disable before switching providers. Enabling a
provider does not change the product's model.

For built-in adapters, use the lower-case provider type (for example
`openrouter` or `yandex_ai_studio`). A new adapter can use its own type
without changing the stand CLI. For an OpenAI-compatible provider, use its
exact public HTTPS base URL in both commands, for example
`pnpm stand ai enable https://provider.example/v1 --id alpha`. Never include
credentials, queries or fragments. The worker matches a fingerprint of that
address, including its path. Changing the endpoint requires separate setup.
A saved key alone cannot add a missing adapter or model capability.

1. **Owner, once per provider and computer account.** In your own terminal at the project
   root run `pnpm stand ai setup openai`. Paste a dedicated development project
   key at the hidden prompt. Keep it out of chat, shell commands and project files.
   The command saves plaintext in `~/.amcore/secrets/ai/openai` with directory mode
   0700 and file mode 0600. It enables no stand.
2. **Agent.** Prepare the ordinary [owner preview](local-stands.md#choose-a-profile) and wait
   for readiness. Use the fork's test profile and test data. For a phone,
   [prepare Wi-Fi access](local-stands.md#review-a-preview-from-a-phone-on-the-same-wi-fi)
   and [share the QR](local-stands.md#handoff-a-preview-with-a-phone-qr). Keep Watch running.
   Profiles with `snapshotOnly: true` cannot enable paid access.
   In another terminal in that checkout, check `pnpm stand status --id alpha`.
   Replace `alpha` throughout with the chosen stand ID.
3. **Agent, only with the owner's explicit approval for the provider on this stand.**
   Run `pnpm stand ai enable openai --id alpha`. Repeat the status command.
   Expect `openai enabled (paid calls possible)`. This checks local access only. It cannot verify the key or adapter.
   Never test a key by calling the provider. Do not enable it for CI or tests.
4. **Owner.** Open the product link on your computer or phone. Check the mode,
   model and data before submitting. Anyone who can use that action can spend
   money, including users of shared demo accounts. Enabling access does not
   authorize an agent to submit a paid request.
5. **Agent.** Run `pnpm stand ai disable --id alpha` and verify `off`.
   Already dispatched requests can finish. Disable all affected stands before
   replacing a key with setup. Revoke a compromised key at the provider.

## Recover access

If an access command cannot acquire the stand lock, wait for the other command
to finish. Check status and retry the requested change. A refused disable
does not revoke permission.

Stopping Watch with Ctrl+C leaves containers running and can leave access on.
Source sync normally preserves access. A worker container restart loses the
in-memory file. For `incomplete`, disable first. For `unknown`, check Docker and
[stand diagnostics](local-stands.md#diagnose-a-slow-or-unavailable-stand).
If revocation cannot be confirmed, stop the stand with `pnpm stand down --id alpha`
and verify shutdown. Treat access as possible until confirmed.
After a new launch or recovery, check status and obtain approval before enabling
again. A new stand starts without permission. Never resubmit an action with an
unknown outcome automatically.

The OS account and local Docker administrators can access secrets. Trust code
that runs in the worker, including edits synced by Watch. The worker stores the
key in a private tmpfs, which the host may swap to disk. Keep the key and its
backups outside repositories and diagnostic bundles.

## Connect a product action

1. Explicitly select an enabled [model for that provider](../ai/providers.md) with the default
   credential slot and the capabilities your action requires. Keep your
   existing default model. Use a local fixture without an environment key.
   Leave ordinary production credentials unchanged.
2. Call `await registry.standAiId(model)` in the product API. A null result
   means no local permission. Offer an explicitly labelled simulation or
   disable the action. A non-null ID identifies the current permission.
   A worker restart can leave this ID in the database even after losing the
   file. Show permission and a cost warning, never promise connectivity.
   Use this check for the preview action only. The API has no worker key,
   so its ordinary `hasCredential` check cannot detect this permission.
3. Check the user's access and explicit confirmation. Compare the ID from the form
   with the current ID. Keep the ID in form data. Show the mode, provider, model
   and a cost warning. If the price is unknown, say so. Reject a mismatch and ask the user to reload.
   Persist that ID with the confirmed action. Queue its reference only.
4. In the worker, pass the saved ID as `standAiId` to the existing
   `ModelGateway` request. Supply `beforeDispatch` to atomically claim the
   action once before provider I/O. Reject repeats and stale jobs. Never
   substitute a newer ID, fall back to another provider or retry on uncertainty.

For offline OpenAI and Claude examples run
`pnpm --filter api test --runInBand --runTestsByPath src/infrastructure/ai/gateway/stand-ai.spec.ts`.
The [example](../../apps/api/src/infrastructure/ai/gateway/stand-ai.spec.ts)
uses the OpenAI and Anthropic adapters with fake transports. It checks the gateway boundary without a provider account.
Test the product form and queue separately with synthetic data.
