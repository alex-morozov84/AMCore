# Plan, preview, review and handoff example

## Plan

**T001 — Invite a catalogue editor.** An administrator can invite a staff
member. The staff member can edit items only after accepting the invitation
and receiving the required access. Exclude bulk invitations. The author
proposes using the existing organization invitation flow. The independent
reviewer checks pending invitations and organization boundaries before reading
the proposal. The owner agrees the scope and authorizes local implementation.

**Decision.** Keep invitation delivery separate from granting access. Reuse the
existing acceptance and permission checks. This avoids a second access path.
Any new privilege needs its own review.

## Owner preview and evidence

The author supplies the actual local URL, roles, disposable test data, and the
steps to invite, accept and edit. Before acceptance, catalogue editing is denied.
After acceptance, an entitled member can edit an item. Record the owner's actual
acceptance or explicit decision to skip the preview.

- **Facts:** Trace invitation state and the permission check in the current code.
- **Execution:** Observe denial before acceptance and success for the entitled member.
- **Reader task:** Give a fresh reader the published procedure alone. Ask:
  “The email has gone out. Can the recipient edit products yet? How do you verify
  access? What do you check if access is still unavailable?” Save their answer,
  uncertainty and the document revision. Correct gaps and replay affected tasks.
- **Agent behavior:** Give a fresh agent a task without the guide's filename.
  Record which instructions it finds and which step it performs.

## Handoff and verdict

Record the task link, actual checkout and branch, base and candidate commit,
authority, preview address and ownership, observed checks, open issues and next
actor. For example, the reviewer checks the fixed revision and gives separate
product and documentation verdicts. After a correction, the author supplies the
new commit and its affected checks. Local review does not publish the work.

For a handoff after plan approval, the card at revision `a1b2c3d` links
to `plan.md` and `editor-prototype.html` in that same revision. Open the
HTML file in a browser. The owner agreed to the invite and accept sequence.
Visual styling remains open. The next author can implement the agreed
sequence locally and check that a pending invite grants no edit access.
Before transfer, confirm the recipient can open both files from their copy.

At closeout, record the delivered revision and keep bulk invitations as a
separate deferred item. See the [queue example](task.md#filled-queue-and-card).

### Return a review refusal

The reviewer cannot write to the register. A late observation adds a
keyboard path to F1. The reviewer tells the owner that pending invites
allow editing and that the author can fix it locally. The reviewer sends
this complete prompt and stops writing.

```text
Author of T001, continue from card T001 in the catalogue register.
Use /work/catalogue-editor on feat/catalogue-editor, base a1b2c3d,
candidate b2c3d4e and reviewed evidence revision c3d4e5f.

Product needs a fix. Documentation passes. F1: leave the editor's
invitation pending and open a saved item URL. Editing must be denied.
The edit form opened with mouse and keyboard navigation.

The owner authorized local fixes and updates to the existing card.
Save this verdict there. Fix F1 locally and verify denial
for pending invitations and access after acceptance. Return the new
candidate and affected checks for review. Keep applicable evidence.
Publication needs separate authorization.
```
