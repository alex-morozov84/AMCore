# Use AMCore with your team's agent instructions

Keep your team's tools and delivery rules. Use this page from the selected product to find its checks, preview options and technical limits. You can start with a read-only review, even if nobody ran the setup wizard.

## Connect your instructions

1. Check what the client actually reads when you select this product. Inspect applicable workspace and product rules, overrides, imports and templates. Starting above the repository or changing directories may leave product instructions unloaded.
2. Offer the team a shortcut so agents can find checks and prepare a phone preview when allowed. If the current instructions already do this, keep them. For a shared workspace, replace Billing with the selected product in this example.

   > Whenever you switch to Billing, open docs/amcore.md from Billing's root. Check its version and local rules. Follow the relevant guide and skill from that copy. If instructions conflict or are unavailable, report the path and pause the affected action.

   For a file loaded inside one product, use this shorter instruction.

   > Before working here, read docs/amcore.md from this product's root and respect our restrictions.

3. Show the exact change, affected products, generation step and undo plan. Ask for approval separately from product setup. If declined, leave the rules alone. For generated instructions change the approved template only. If inaccessible or unsafe to regenerate, give the snippet to its maintainer.
4. In a fresh session check that the client reads the intended file and opens this copy of the guide. Check one applicable instruction, intact team rules and unchanged neighbours after regeneration. To undo, agree on removing only that addition at its source, regenerate if needed and check again.

Without a loaded instruction or a deliberate visit to this page, discovery is uncertain. On a switch or resume, recheck the root, version and rules. Never carry permissions, data, URLs or skills across products. If conflicting instructions persist, clarify the source or restart in the right root.

## First look without changes

1. Read [project identity and team process](../PROJECT_CONTEXT.md) and the selected rules. In a declared product an absent team process selects the included process. Check Git workflow, CI, access, testing, local runs, previews and deployment separately. If identity conflicts or a selected file is missing, name the gap and ask before dependent work.
2. Compare available local history and settings with [product setup](frontend/brand-theme-and-tokens.md#configure-a-new-product). Check purpose, update policy, languages, metadata, theme, progress bar, icons, both panels, access and design choices. Defaults alone cannot establish setup history. Remote protection and working sign-in need separate evidence.
3. Report what works with evidence, useful options, outstanding choices, required permissions and unknowns. Include preview limits even when local runs are forbidden. Explain when phone review would be available. Read only non-secret local material. Do not edit, create tasks, contact services, start stands or run setup, even in preview mode.

## Find the procedure for a task

Search by user action in the [documentation map](README.md), section and package READMEs and guide headings. Check the installed version, settings, package scripts and relevant tests when needed. Read only the applicable sections.

Check descriptions in [local skills](../.agents/skills). If automatic discovery misses one, open its SKILL.md here when permitted. Check the path even for a familiar name. Never bypass a disabled skill or a trust restriction. Some tasks need only a guide. When explaining a configuration change, identify related features that stay unchanged, required generation and checks, and how to roll back.

- For a configured product with local runs allowed, use [managed development](operations/local-stands.md#develop-a-configured-product). Run `pnpm local`, wait for `Auto-update ready` and verify the edit in that checkout. Check restart limits. Respect ownership and database checks. Never bypass a refusal with direct writes.
- If a [queued command](operations/local-resources.md) waits, inspect `pnpm resources`, explain the delay and keep the original process. It resumes automatically.
- Choose a [focused check](operations/adding-tests.md) and retain the first failure. For [web changes](frontend/testing.md), check compilation, logs and browser behaviour. Check [installed framework docs](../CONTRIBUTING.md#before-submitting-a-pr) before affected changes. For substantial journeys apply [UI design](../.agents/skills/amcore-ui-design/SKILL.md) before development and preview.
- For an allowed [owner preview](operations/local-stands.md#handoff-a-preview-with-a-phone-qr), verify HTTPS, screen and access. For a supported portal, the agent sends both checked links and opens the phone QR on the owner's computer without waiting for another request. Encode only the verified phone URL. Keep test credentials separate. The owner confirms device prompts. Panels lack this Wi-Fi path. Explain limits and provide the checked computer link where allowed.
- If the team reviews only after deployment, tell the owner which screen to open, what to do, what to expect and which checks remain pending. Follow separate permissions for tests. A preview request never authorizes deployment.

## When updating

Follow the [fork update procedure](operations/updating-a-fork.md#update-to-a-selected-release). Offer a missing connection in the first assessment, even if the update itself must wait. Compare the last verified AMCore revision with the verified target, including intervening notes, guides, skills, settings and code. The initialization version may be older.

Explain what changed, moved or disappeared, what applies automatically and what needs a decision or check. Distinguish newly documented behaviour from new functionality. With an unknown baseline report current availability only. On older versions without this page use local guides and check the target [changelog](../CHANGELOG.md). Never substitute an unrelated checkout.

Check team choices and instructions even after a clean merge. Recheck after regenerating them. No repeat initialization is needed.
