# Choose how to design screens in a product

Both modes keep the product's style, the [eight UX checks](ux-checklist.md)
and an independent review of the running screen. AI design tools are optional.
The application, builds and CI do not need them.

## Choose or change the workflow

In a new product, answer **How should we design screens?** after choosing the team
process. In chat, describe the product in one message or take one question at a time.
The agent uses your answer at that wizard step. Check **Show file changes** before applying.
See [setup and recovery](brand-theme-and-tokens.md#configure-a-product-with-an-agent).

| Choice                                 | What the team agrees to                                                                                                                                                | Saved value  |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Standard AMCore                        | Use product examples and independent review. No external setup or required three-way comparison.                                                                       | `amcore`     |
| AMCore with Impeccable                 | Follow the [required steps](#use-the-selected-workflow) for each task. Compare three layouts in the browser when the choice is open. Allow extra time and agent usage. | `impeccable` |
| Decide when designing the first screen | Start with standard AMCore. Discuss the choice on the first substantial screen. This is the initial default.                                                           | Field absent |

An existing product can change one line in the Identity section of
`PROJECT_CONTEXT.md` without initializing again. With owner agreement, insert or
replace the following line beside Team process or Workflow mode.

```md
- **UI design:** impeccable
```

Use `amcore` for standard review. Remove the line to defer. Keep only one field.
If it is empty, repeated or unknown, confirm the intended mode and correct the line
before running setup or loading tools. Review the diff and follow the team's Git process.
A rerun offers the current value. Scripted setup preserves it when the flag is absent.
Saving a choice grants no permission to download, run tools or start extra agents.

If the team maintains its own root instructions, keep them. Include this entry point
in the rules agents actually read, adjusting the path for the file's location.

> Before planning or reviewing a screen, follow
> [amcore-ui-design](../../.agents/skills/amcore-ui-design/SKILL.md) and read the project's UI design choice.

## Use the selected workflow

Start at [amcore-ui-design](../../.agents/skills/amcore-ui-design/SKILL.md).
Read the team process and the agreed and rejected examples in the product's
`DESIGN.md`. Preserve the owner's design, FSD boundaries, shared components,
semantic tokens, translations and accessibility. Discuss conflicts before changing
an agreed design. Record only approved decisions in the product's design file.

1. For API work without UI changes, follow the normal API checks. For a typo or
   isolated spacing change, inspect the corrected and adjacent states. Skip the mode question.
2. For a new screen or a material change to navigation, composition, forms or recovery,
   check the field. If absent, explain both modes using this screen. For example,
   compare opening details in a row, a panel or a separate page on a phone.
   In the question itself, explain the extra time and agent usage. Say that
   choosing Impeccable makes the applicable steps mandatory. Saving the choice
   does not authorize installation or execution. Offer deferral and explain
   that standard AMCore applies to this task.
   Ask once during planning. Respect deferral for the entire task, including resumed sessions.
3. For every substantial journey, apply all eight checks before coding and before
   showing it. Compare a local journey and a mature example. Record the choice.
   Follow the [independent preview procedure](../contributing/team-workflow.md#prepare-the-owner-preview).
   With standard AMCore or deferral, continue without loading Impeccable.
4. With Impeccable selected, follow the [local workflow](impeccable.md)
   for the applicable stages. Load each reference when needed. A focused repair
   keeps the same journey. Reproduce the problem, apply the relevant technique,
   fix it and recheck the same and adjacent states. Reclassify if the path changes.
5. For review alone, reconstruct what the original task required and verify the
   actual result. Do not edit without permission. Use critique for design and
   audit for technical review when the project selected Impeccable.

## Check for missing work

Before reading the author's plan, the reviewer independently derives the task type,
required steps and expected outcomes from the request, project rules and approved
design. Keep that first answer separate until the author has planned the work.
Compare both lists before code. Resolve omissions and mistaken classifications.
Use the team's existing work record. Add the reason, actor and observable result for
each required step. Changes in scope reopen the affected decisions.

Before showing the owner, each participant records their observations before
seeing the other's. Compare the original requirements with both the plan and the
running result. Check the revision and build, route, role, data marker, action,
visible result, return path and desktop and phone evidence. Mark emulation.
For tool runs keep the version, exit status, coverage and local evidence link.
Open the original evidence. Exclude credentials, private URLs and session state.

Missing work, an old build, a login redirect, the wrong tab and an unfinished
load do not pass. Return gaps to the author. Repeat affected checks after changes.
Mark each result as verified, inapplicable with reason, missing, failed, replaced
or unconfirmed. Keep the product result, the agreed process and native tool
coverage separate. See [recovery](impeccable.md#recover-or-disable) for unavailable tools.
