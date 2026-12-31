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
2. Compare local history and settings step by step with [product setup](frontend/brand-theme-and-tokens.md#configure-a-new-product). Cover purpose, update policy, languages, metadata, theme, progress bar, icons, both panels, access and design. Report evidence, useful options, deferred decisions and unknowns. Defaults cannot prove setup history, remote protection or working sign-in.
3. Even when local runs are forbidden, explain when a phone QR would be available. It requires permission for a preview on a Mac with private Wi-Fi and verified HTTPS links.
4. Read only non-secret local material. Do not edit, create tasks, contact services, start stands or run setup, even in preview mode.

## Find the procedure for a task

Search by user action in the [documentation map](README.md), section and package READMEs and guide headings. Check the installed version, settings, package scripts and relevant tests when needed. Read only the applicable sections. Explain how to use the procedure and where it applies.

Check descriptions in [local skills](../.agents/skills). Read and apply the relevant SKILL.md here when permitted, even if automatic discovery misses it. Check the path even for a familiar name. Never bypass a disabled skill or a trust restriction. Some tasks need only a guide. When explaining a configuration change, identify related features that stay unchanged, required generation and checks, and how to roll back.

- For signup, organization creation or staff login restrictions, [set product access](product-admin/placement-and-sessions.md#set-product-access) and check the approved modes before deployment.
- For “show me the result”, check team permissions and [plan the owner preview](contributing/team-workflow.md#preview-links-and-handoff) before starting a stand. For an allowed local review, [choose a compatible profile](operations/local-stands.md#choose-a-profile) for `pnpm stand preview`.
  - For an eligible protected demo screen, [issue a one-time link](operations/local-stands.md#open-a-signed-in-preview-on-this-computer) for the stand computer only. Use the ordinary URL and manual login for product profiles, MFA simulations and unsupported stands.
  - For permitted phone review of a portal or enabled panel on a Mac, [prepare private Wi-Fi access](operations/local-stands.md#review-a-preview-from-a-phone-on-the-same-wi-fi) at startup. Verify the screen and role through both HTTPS links on one stand. The agent sends both links and [opens the phone QR](operations/local-stands.md#handoff-a-preview-with-a-phone-qr) on the owner's computer without waiting for another request. Encode only the checked phone URL. Keep credentials separate. The owner confirms device prompts.
  - For Console, supply a fresh code from `pnpm stand code --id <id>` when the form requests it. Keep the code outside the QR.
- If the team reviews only after deployment, tell the owner which screen to open, what to do, what to expect and which checks remain pending. Follow separate permissions for tests. A preview request never authorizes deployment.
- For real AI, [enable a provider on one local preview](operations/stand-ai.md). Require explicit owner approval for that stand. Never ask for a key in chat.

- For [ordinary development](operations/local-stands.md#develop-a-configured-product) in a configured product that permits local runs, use `pnpm local`. Wait for `Auto-update ready`, check restart limits and verify the edit in that checkout. A direct dev server or mock API cannot complete an owner preview.
- If your managed build fails, check [standing approval for queue recovery](operations/local-resources.md#use-standing-approval-for-your-own-build) before asking the owner. Stand cleanup needs separate authority.
- If a command waits or cannot write to the [queue](operations/local-resources.md), inspect `pnpm resources`. If registration was denied, report the missing access and request it for the managed command. If already waiting, explain the delay and keep the original command running. It resumes automatically. Never bypass ownership or database checks.
- [Check CI coverage](contributing/team-workflow.md#verify-the-result-and-the-instructions) before scheduling a [focused check](operations/adding-tests.md). Retain the first failure. For [web changes](frontend/testing.md), check compilation, logs and browser behaviour. Read [installed framework docs](../CONTRIBUTING.md#before-submitting-a-pr) before affected changes and name the pages in your handoff. For substantial journeys apply [UI design](../.agents/skills/amcore-ui-design/SKILL.md) before development and preview.

## When updating

Follow the [fork update procedure](operations/updating-a-fork.md#update-to-a-selected-release). In the first assessment, even if integration must wait, offer any missing connection as a separate decision. Name the active source and affected products. If the template or scope is unknown, ask who maintains it and request confirmation. Offer an exact [preview of the change](#connect-your-instructions) before approval. Compare the last verified AMCore revision with the verified target, including intervening notes, guides, skills, settings and code. The initialization version may be older.

Explain what changed, moved or disappeared, what applies automatically and what needs a decision or check. Distinguish newly documented behaviour from new functionality. With an unknown baseline report current availability only. On older versions without this page use local guides and check the target [changelog](../CHANGELOG.md). Never substitute an unrelated checkout.

Check team choices and instructions even after a clean merge. Recheck after regenerating them. No repeat initialization is needed.
