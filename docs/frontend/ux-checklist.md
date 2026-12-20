# UI/UX: before showing a screen

Design for a person who has not read the source or discussed the task with you.
A working API and passing tests do not prove that the interface is understandable.

In a product, check the [selected workflow](ui-design.md) and required steps first.

For a new or materially changed journey, apply these checks before implementation
and again before the owner preview:

1. **Start with the person's goal.** State who uses the screen, what they need
   to finish, and how they recognize success. Do not expose internal task boundaries.
2. **Compare before development.** Find the closest journey in the product and
   an example in a mature application or design system. Compare actions, visible
   outcomes and applicable states. Record what you inspected, what you will reuse,
   and why any departure fits. If no suitable example exists, record the gap and
   how you will verify the choice. Use the product's agreed `DESIGN.md` if present.
   Forks can start with the [design decisions template](./examples/DESIGN.template.md).
3. **Make the next action clear.** Show one primary next action. Group alternatives
   by purpose; separate destructive actions from the main path. Keep controls near their data.
4. **Write for people.** Name the action and its object, such as “Refresh list”.
   Explain what happened, what happens next, and what the person can do.
   Use names, not raw IDs. Explain data loss, access changes and invalidated links visibly, not only in tooltips.
5. **Explain consequences before confirmation.** Separate form, review and result
   when the action needs them. Make cancellation unambiguous. Back preserves input;
   clearing a draft is explicit. Explain irreversible effects before the final action.
6. **Complete the recovery path.** Cover empty, loading, success, refusal, failure
   and unknown results. Keep unfinished work discoverable. Refresh shows freshness;
   it must not imply a resend or a successful mutation. Offer a safe next step.
   For new screens, layout changes and live data, compare
   [loading skeletons](./architecture-and-conventions.md#loading-skeletons)
   with the ready page and nested results on desktop and phone. Check code
   and data delays separately, including search and filters.
7. **Inspect the actual journey.** Start where the user begins the action and reach
   its visible result. Check whether a new user can find each action and complete
   the journey without an avoidable step. For a changed form, inspect the affected
   feedback, focus and recovery. Use [shared password fields](./shared-ui-and-shadcn.md#password-fields-and-page-titles)
   where applicable.
8. **Inspect the composition.** Compare desktop and phone screenshots with the
   agreed journey and examples.
   Look for duplicate headings, competing actions, inconsistent alignment and
   spacing, and cramped text or controls. Label emulation as such. Apply the
   [field and button size rule](./shared-ui-and-shadcn.md#put-a-field-and-button-on-the-same-row).

Use the [preview procedure](../contributing/team-workflow.md#prepare-the-owner-preview)
for the first-preview check budget. Cover other affected states, supported
languages, keyboard and accessibility in the applicable delivery checks.

Before handoff, record the relevant pattern choice, actual checks and remaining gaps
in the project's work record or PR. Use the owner preview after you have walked the changed journey yourself.
Technical details: [interaction patterns](./architecture-and-conventions.md#interaction-patterns-buttons-tabs-and-lists)
and [runtime verification](./testing.md).
