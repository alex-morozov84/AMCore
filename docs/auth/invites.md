# Organization invitations

An organization manager can invite a person by email and choose a complete set
of roles. The recipient signs in or creates an account, verifies their email,
reviews the organization and roles, and explicitly accepts. Signing in, signing
up, opening a link or verifying an email never creates membership.

For example, invite Dana with `MEMBER` and your organization’s `Analyst` role.
Acceptance creates one membership with both roles. If Dana already has access,
acceptance reports `already_access` and preserves Dana’s existing roles.

Management, private inspection, acceptance and receipt recovery require a personal
bearer credential. Public admission and invited registration use the scoped
continuation protocol below; neither requires an existing account. API keys cannot
issue, inspect, accept, reissue or revoke invitations. Management additionally
requires actual membership in the selected organization and unrestricted
`manage:TeamAccess`; a platform administrator has no invitation bypass.

## Issue, find and manage invitations

For ready UI, user scenarios and custom presentation, see
[Manage and accept invitations](../product-admin/invitations.md).

Paths in this guide are relative to `/api/v1`. The interactive API reference at
`/docs` documents schemas, authentication and error responses.

| Action              | Request                                                                                  | Result                                              |
| ------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Issue               | `POST /organizations/{orgId}/invites`, `{email,roleIds?}`                                | `202 {status:"invited"}`                            |
| Find                | `GET /organizations/{orgId}/invites?page=1&limit=20&status=pending&search=dana`          | Paginated complete invitation rows                  |
| Discover roles      | `GET /organizations/{orgId}/invites/role-choices`                                        | Paginated compact roles plus complete `defaultRole` |
| Repeat issuance     | `POST /organizations/{orgId}/invites/{id}/reissue`, `{expectedGeneration,mode:"repeat"}` | `202 {status:"invited"}`                            |
| Replace role intent | Same reissue path, `{expectedGeneration,mode:"replace",roleIds}`                         | `202 {status:"invited"}`                            |
| Revoke              | `DELETE /organizations/{orgId}/invites/{id}?expectedGeneration=1`, no body               | Empty `204`                                         |
| Recover own command | `GET /organizations/{orgId}/invite-operations/{operationId}`                             | Committed safe acknowledgment or `unknown`          |

Issue, reissue and revoke require `X-Invitation-Operation-Id`, a freshly generated
UUIDv7 with a cryptographically random suffix. Use `createInvitationOperationId()`
from `@amcore/shared` in an application client. Keep the same ID and exact command
when recovering an uncertain result; a deliberate new action uses a new ID.

```bash
curl -X POST 'https://api.example.com/api/v1/organizations/<org-id>/invites' \
  -H 'Authorization: Bearer <organization-jwt>' \
  -H 'X-Invitation-Operation-Id: <fresh-uuidv7>' \
  -H 'Content-Type: application/json' \
  -d '{"email":"dana@example.com","roleIds":["<member-role-id>","<analyst-role-id>"]}'
```

Replace bracketed placeholders with your organization’s values. `roleIds` must
contain 1–20 unique, assignable IDs. Omission resolves the concrete system MEMBER
role once at fresh issuance. An explicit empty set is invalid. A missing or
ambiguous default role fails rather than inventing a label or permission set.

`202` confirms a committed invitation decision, including a silent no-op for an
existing member. It does not reveal whether an account exists or confirm email
delivery. No email is sent to an existing member. Another pending or retained
expired invitation returns `409 INVITE_ALREADY_PENDING`; find and explicitly
reissue it instead of silently rotating its link.

The list defaults to pending invitations. `status=expired` includes invitations
for 30 days after expiry; `all` combines both. Search is literal canonical-email
contains, at most 254 characters. Pagination defaults to 20, allows 1–100 rows and
pages 1–10000. Rows sort by latest issuance then ID and include generation,
issuance/expiry timestamps, status, complete role intent and `intentValid`.
`issuedAtEstimated` marks migrated issuance dates estimated from original creation.
No invitation token/hash, inviter identity or delivery status is returned.

A reissue increases generation, gives a new seven-day deadline and invalidates
all earlier tokens and continuations. Repeat preserves the entire role set.
If a requested role was deleted, the list retains its issued name and ID with a
null live role. Repeat and acceptance fail; replace requires choosing the entire
new role set. Permissions of live roles remain current, including permission
edits after issuance. Generation protects role selection, not an ACL snapshot.

Revoke affects the invitation only. A same-generation repeat revoke is safe;
accepted invitations return `409 INVITE_SETTLED`. To remove organization access,
use the member-management API. A stale `expectedGeneration` returns
`409 INVITE_GENERATION_CONFLICT`; refresh before making another decision.

## Inspect and accept as a direct API client

Authenticate with a current personal session. Inspect the token from the original
email before presenting consent:

```http
POST /api/v1/auth/invites/inspect
Authorization: Bearer <personal-jwt>
Content-Type: application/json

{"token":"<invitation-token>"}
```

A matching unverified account receives `{state:"verify_email",email}`. Verify
through the ordinary email-verification flow and inspect again. A matching
verified account receives `ready` with invitation ID, generation, organization,
complete current role names/descriptions and expiry, or `already_access` with
organization and descriptor. A mismatched account receives a generic account
mismatch without the recipient email, organization or roles.

Save the returned ID/generation as nonsecret consent intent, then send:

```http
POST /api/v1/auth/invites/accept
Authorization: Bearer <personal-jwt>
X-Invitation-Operation-Id: <fresh-uuidv7>
Content-Type: application/json

{"expectedInviteId":"<inspected-invite-id>","expectedGeneration":1,"token":"<invitation-token>"}
```

Successful fresh acceptance returns
`{status:"accepted",organizationId,memberId}`. Existing access returns
`{status:"already_access",organizationId}` without replacing roles. Current
primary email, verification, invitation generation, complete roles and database
expiry are checked under locks. Membership, role links, ACL change, audit and
operation receipt commit atomically.

Invalid, expired, revoked, superseded, consumed or deleted-role credentials fail
fresh execution. An already committed matching operation returns its original
result even when the credential has since expired or been consumed. The same ID
with a different target/generation conflicts before credential lookup.

## Recover an uncertain outcome

A timeout or `503` can occur after commit. Do not automatically create a new ID
or repeat a mutation. Read your own operation:

```http
GET /api/v1/auth/invites/operations/<operation-id>
Authorization: Bearer <current-personal-jwt>
```

A committed proof contains `intent`, original `result` and current
`access:"present"|"removed"`. Compare its intent with your saved descriptor.
It requires neither the old token nor a continuation. Removed access stays
removed; recovery never grants membership again. Organization or account hard
deletion removes its proof.

`{state:"unknown"}` does not prove rollback: an earlier request may still be
running. With a valid credential, explicitly retry the identical command with
its original ID, which serializes against that request. Without a credential,
use read-only recovery/current-state inspection; reopen the original email for
fresh consent when needed. First execution is limited to 24 hours from the UUIDv7
timestamp, with at most five minutes of future skew. Completed proofs are
retained 30 days; a pruned old ID cannot execute as a new command.

## Scoped signup and authentication

A server client can exchange a valid invitation token with
`POST /auth/invites/continuations`, `{token}`, obtaining
`{credential,expiresAt,intent}`. The credential is a 256-bit scoped secret, with a
30-minute absolute lifetime capped by invitation expiry. Store it server-side.
Only its hash is stored in the API database. Admission never consumes the invite
or creates an account, so email-link scanning cannot join an organization.

Send `X-Invitation-Continuation` to these endpoints:

| Endpoint                                   | Request                                                                                      | Result                                                                    |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `POST /auth/invites/continuations/context` | Empty body                                                                                   | Fixed signup `{email,expiresAt}`, no account-existence information        |
| `POST /auth/invites/register`              | `{password,name?,locale?}`                                                                   | Unverified ordinary account, personal auth credentials and refresh cookie |
| `POST /auth/invites/continuations/inspect` | Personal bearer, empty body                                                                  | Same private inspect states as direct-token inspection                    |
| `POST /auth/invites/accept`                | Personal bearer, operation header, `{expectedInviteId,expectedGeneration,continuation:true}` | Explicit acceptance/replay                                                |

Invited registration derives email from current invitation authority. It never
creates an organization/member or marks email verified. Expiry/reissue before
its account-creation transaction commits prevents creation. The user, first
session, authentication handoff and verification token commit in one transaction;
the final expiry check runs after all of them. If the account was
committed but the response was lost, sign in from the ordinary sign-in page.
Use the same account, then reopen the original invitation email. If you forgot
the account password, reset it before signing in. A later reissue can leave an
ordinary account without access.

`AUTH_PUBLIC_SIGNUP_ENABLED` defaults to `true` only with [configurable signup](../product-admin/placement-and-sessions.md#set-product-access).
Set it to `false` to close
ordinary email and new-account OAuth registration. Existing accounts can still
sign in. Valid invitation signup remains available; invited OAuth additionally
requires matching canonical provider email and current invite intent. Existing
provider verification/linking rules apply. Telegram remains link-only. Read
`GET /auth/signup-policy` for a public projection; hiding a register button does
not enforce this policy.
Check that a new invitee can pass any staff admission check before receiving membership.

Verification never joins or creates a session. A verification email opened in a
new tab has no invitation selector: return to the invitation tab and refresh
current identity, or reopen the original invitation email. Another device or an
expired continuation requires sign-in and reopening the original email. Password
reset revokes sessions; sign in again and reopen, without a revocation bypass.

Server BFF clients can opt into durable authentication handoff using paired
`X-Invitation-Auth-Attempt-Id` and `X-Invitation-Handoff-Key`, alongside valid scoped
continuation. OAuth start also requires matching `X-Invitation-Attempt-Id`.
New session/account and the handoff record commit together. Legacy handoff clients confirm with
`POST /auth/invites/auth-handoffs/{attemptId}/confirm`, using the cleanup key and
exact newly issued personal session. Current private browser adapters instead use
[MFA combined publication](mfa-foundation.md#browser-adapter-contract), which
confirms the invitation handoff and publishes its exact family in one transaction.
The legacy confirmation endpoint alone cannot finish that protected publication. Abort with the cleanup key revokes only an
unconfirmed tagged session; confirmed abort conflicts. Confirmation expires in
60 seconds and a database-only minute sweep revokes overdue pending sessions.
Pending/aborted sessions cannot refresh into an ordinary child or use personal
invitation endpoints. Repeating the same auth attempt never issues another session.

## Browser BFF contract

Open the original invitation again when the previous browser session has ended.
A new invitation can start without the previous account. An already started
invitation still requires its own recipient and session checks.

Browser paths use `/api`, not the direct API `/api/v1`. Use the public typed
clients rather than manually duplicating schemas. A flow binding is
`{flowId,flowRevision,sessionBinding}`; IDs/revisions select state but are not
credentials. Requests also require the current HttpOnly browser proof, exact
origin and appropriate personal session. Changed authority retires the flow.

Management paths under `/api/product-access/organizations/{orgId}` mirror
`invites`, `invites/role-choices`, `invites/{id}/reissue`,
`invites/{id}?expectedGeneration=...` and `invite-operations/{operationId}`.
Send `X-AMCore-Context-Session` from current bootstrap and an operation header
for commands. Success uses `{binding,data}`. Create/reissue return 202; browser
revoke returns 200 with `data:{status:"revoked"}` only after direct API empty 204.
Unknown outcomes retain the same operation ID and complete command.

| Method and path suffix under `/api/invitation-flows/{flowId}` | Body                                                        | Successful result                                                                       |
| ------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `GET context`                                                 | None                                                        | `200 {binding,data:{email,expiresAt}}` or pending auth state                            |
| `GET inspect`                                                 | None                                                        | `200 {binding,data:<private inspect state>}` or pending auth state                      |
| `POST auth-context`                                           | `{}`                                                        | Neutral browser attempt, including `attemptId`; no login or membership                  |
| `POST login`                                                  | `{binding,email,password}`, `X-AMCore-Login-Attempt`        | Completed `200` auth envelope, or `202 {kind:"mfa",flowBinding}` requiring continuation |
| `POST register`                                               | `{binding,password,name?,locale?}`                          | Same envelope,201; server selects email                                                 |
| `POST auth-handoffs/{attemptId}/ack`                          | `{binding}`                                                 | Same auth envelope,200; confirms current new cookie                                     |
| `POST accept`                                                 | `{binding,operationId,expectedInviteId,expectedGeneration}` | `200 {binding,data:<acceptance result>}`                                                |
| `POST switch-account`                                         | `{binding}`                                                 | `200 {binding,data:{status:"signed_out"}}`                                              |
| `POST oauth/{provider}`                                       | `{binding}`                                                 | `200 {binding,authorizeHref}` for a code-owned local redirect                           |
| `POST verification-status`                                    | `{binding}`                                                 | `200 {binding,data:{user,inspection}}`                                                  |
| `POST verification-return`                                    | `{binding}`                                                 | `200 {verifyHref}`; explicit same-browser return selector                               |

Only a successful `GET inspect` with `state: "ready"` returns
`X-AMCore-Context-Session` for reading the account time setting. This separate
v2 binding grants no access. Keep the original v1 or v2 `binding.sessionBinding`
for flow operations. Never substitute it for a missing header. Without the
header or an available setting, show the temporary UTC notice and keep consent
available. Reload the page to check the setting again.

Before invitation login or registration, the typed client sends `{}` to
`POST auth-context` for that flow. The server verifies the active flow
and selects the invitation intent. The ordinary sign-in endpoint cannot
supply this proof. Send the returned `attemptId` as `X-AMCore-Login-Attempt`.
Preserve that attempt and its cookies. Check the original result before
taking another action. Never create a second attempt to recover the first.
The web invitation form sends the current page language as `locale`. The new
profile stores that language and uses it for the verification email and later
portal sign-in.

A login `202` is not a published session or an invitation acknowledgment. Use the
existing MFA browser flow to complete required proofs and exact combined publication;
keep backend tokens and restricted continuation secrets in the BFF. A changed
owner/family/flow requires the supported recovery or original-link reopen, never
an automatic password replay. Publication still does not accept membership.

Pending reads return `{state:"authenticating",binding}` or
`{state:"completing_signin",binding,handoff:{attemptId}}`. They never confirm
login themselves. Acknowledgment checks the exact current cookie/session and
attempt; authentication does not accept membership. A lost authentication result
requires observation/acknowledgment recovery, without automatic credential replay.
The ready UI synchronizes a known incorrect-password rejection before allowing retry.

If the API confirmed an invited registration but the BFF could not publish the new
session, `POST register` returns `503` with `errorCode: REGISTRATION_SIGN_IN_REQUIRED`
and no cookie ([results](../frontend/api-consumption.md#registration-results-in-the-web-application)).
Do not submit the registration again. The recipient page keeps a notice and reads
the flow context, which is in exactly one of these states:

- An active flow (current binding) enables invitation sign-in with the chosen
  password. Membership still needs explicit acceptance.
- A pending attempt keeps the "Signing in" recovery screen until it settles or its
  window (about a minute) closes.
- An expired attempt shows "This invitation session has changed": reopen the original
  invitation email.

If the context cannot be read, the recovery screen stays with its refresh action.

If Redis refuses the first reservation, the API is not called and nothing is created.

`GET /api/invitation-operations/{operationId}` performs read-only acceptance
recovery under the current personal session without an active flow. Match the
saved intent and show current access, including removed access. Storage contains
only nonsecret operation/intent descriptors; no password or continuation secret.

Explicit verification return consumes
`POST /api/invitation-verification-return/{selectorId}` with
`{expectedSessionBinding}` and returns `{binding,destination}`. Its single-use
selector is bound to owner, origin, epoch, flow revision and current session;
ordinary verification email contains no such selector. Navigation is returned only after fresh
verified-account observation; an invalid/expired selector requires reopening.

The legacy site `/{locale}/invite/accept?token=<invitation-token>` ingress exchanges
its token server-side and redirects 303 through an optional cookie-confirming
bootstrap to a clean flow address. GET never joins. Raw tokens do not enter
rendered props, query-cache keys or Redis owner records. The initial URL still
reaches browser/request infrastructure: disable email link tracking and redact
it at ingress. A clean flow URL cannot be copied as authority to another browser.
Late cookie replacement closes previous flows with original-link reopen guidance.

HTTPS uses `__Host-amcore_invite_browser` (HttpOnly, Secure, SameSite=Lax,
Path=/, no Domain). Owner lifetime is an absolute 24 hours; flows expire at the
shorter continuation deadline. Local HTTP requires the explicit exact trusted
loopback `WEB_INVITATION_LOCAL_HTTP_ORIGIN`; it uses
`amcore_invite_browser_local` with Secure=false. No `NODE_ENV` or forwarded-host
bypass exists. See [browser proof configuration](../frontend/browser-security-and-csp.md#invitation-browser-proof).

## Security, limits and operations

Invitation JSON is bounded to 16 KiB; admission and acceptance use 2 KiB. Queries use
2 KiB and responses 256 KiB. Unknown/duplicate query keys and unexpected bodies on
bodyless commands are rejected. Reads use coherent bounded snapshots. Writes
use a two-second lock ceiling and the existing stricter four-second transaction
ceiling, without automatic retries.

Public admission allows 20/minute/IP; scoped reads 60/minute/credential, invited
registration 5/hour/email and IP, management commands 20/minute/actor and
organization, including receipt replay. Fresh create and repeat/replace reissue
also share the stricter issuance-attempt allowance: 3 per hour per organization
and canonical recipient email, and 30 per hour per actor and organization.
Admission is atomic in Redis and fails closed when Redis is unavailable; limiter
keys contain a digest of the email, not the address. Each admitted fresh attempt
extends that counter's one-hour window. Matching committed receipt replay is
checked first and does not consume another issuance allowance or send again.
An existing-member create no-op still counts as a fresh attempt; an admitted
attempt is not refunded if its later database work rolls back. Other HTTP/global
limits still apply to replay. `429` carries `Retry-After` (3600 seconds for an
exhausted hourly allowance); wait before making a fresh request.
Existing login/verification/reset/OAuth and global rate limits remain active.

Accept also counts failed attempts per source address and per token fingerprint. Over
the limit it returns `429`. When those counters cannot be checked, it returns `503` with
`SERVICE_UNAVAILABLE` before the invitation is looked up, so nothing changed and the
same operation ID can be repeated after a short delay. A failed accept keeps its own
error even when recording the attempt fails. See
[failure counters](concepts.md#api-key-and-invitation-failure-counters).

Secret-bearing invitation endpoints return `no-store`, `no-referrer` and
`noindex,nofollow`. Generic browser BFF proxying closes the entire invitation
family, including encoded aliases, and strips browser-supplied invitation secret
headers. Use dedicated server adapters; do not expose API refresh/access or
continuation credentials in browser storage, URLs, component props or query keys.

Email dispatch is best-effort after commit. The transaction captures organization
name, inviter name/email and the complete issued role names under its existing
locks; this ephemeral snapshot supplies localized English/Russian content even
if display metadata changes afterward. The command waits at most 250ms for its
single direct dispatch attempt after commit. A timeout or provider rejection does
not undo the invitation, audit or receipt; `202` never promises delivery. A late
provider completion may still deliver the original link. There is no automatic
retry or second send on receipt replay. An explicit fresh resend rotates the link
and consumes the issuance allowance. Secret links go directly to the provider,
never through BullMQ. Disable link tracking and redact query credentials
at your ingress/mail infrastructure; application headers alone do not protect
initial request history or external provider logs. See [email security](../email/security.md).

Expired invitations remain recoverable by managers for 30 days after expiry.
Accepted/revoked records remain 30 days after settlement. Daily cleanup makes records eligible after those retention cutoffs and deletes
bounded batches with locked current-state checks; a reissued row cannot be
removed using stale expiry. Continuations expire absolutely; operation proofs
are pruned after 30 days and settled handoff metadata after 24 hours.

## Upgrade an existing installation

Stop and drain old invitation writers before deploying migration
`20261004190000_invitation_intent_and_settlement` with the matching application.
The old `POST /organizations/{orgId}/members/invite` route is removed; migrate
writers to the new invitation namespace and operation/generation contracts.
There is no legacy alias with silent token rotation. The atomic issuance limiter
uses a new digest-based Redis key namespace; old non-atomic counters cannot be
carried across implicitly. To preserve a full hourly allowance across an upgrade,
drain old issuance writers and wait one hour before enabling new issuance. Do not
run old and new writers together or assume their counters form a shared budget.

Existing concrete role assignments become singleton immutable intents. Tokens,
hashes and deadlines are preserved; generation starts at 1. Issuance time is
estimated from creation and marked accordingly. Legacy null-role rows are marked
invalid, with no substituted MEMBER role. Earlier migration behavior may already
have revoked such rows; terminal state is preserved. Explicitly issue or replace
valid role intent as appropriate. Restore a compatible application/database pair
for rollback; old single-role writers are incompatible with the new schema.

## Operator first-administrator invitations

[Operator provisioning](../product-admin/organization-provisioning.md) has separate personal SUPER_ADMIN admission. It creates an organization and fixed ADMIN invitation atomically, without adding the operator as a member. Verification and explicit recipient acceptance stay required.

Both active initial and additional administrator invitations are managed through that operator workflow. Ordinary manager create/reissue/revoke targeting either type return `409 PROVISIONING_MANAGED`; unmarked invitations and replay of already committed ordinary commands keep their current contracts.

For a managed initial or additional administrator invitation, an existing member without canonical ADMIN receives `409 PROVISIONING_ADMIN_CONFLICT` (initial) or `409 ADMIN_MEMBER_ASSIGNMENT_REQUIRED` (additional) before claim. A platform operator can use the separate [explicit member assignment](../product-admin/organization-administration.md); acceptance itself never performs this promotion. An existing ADMIN still receives a consent step; acceptance records the original grant without duplicating it. Ordinary `already_access` continues preserving roles. Initial completion survives invitation retention and never restores later removed access.

## Frontend destination and session isolation

Existing invitation rows and already-issued root links stay site-owned. All new
organization invitation writers, including management, provisioning
and administrator recovery, issue admin-bound rows with the current placement
fingerprint. The email CTA uses the matching public admin origin/path and locale.
Registration and mailbox verification happen before membership acceptance, even
with public signup closed. Login alone grants no organization access.

The BFF keeps new admin owner/bootstrap/OAuth/verification/staging journals in v2
namespaces, with their own browser proofs and placement/audience fences. Legacy
site journals retain v1 bindings. Shared-path ordinary auth retires both journals;
separate staff-host auth touches only its own. Flow/selector IDs never substitute
for the correct owner proof or choose a vault by themselves. An ambiguous match
fails closed. Atomic publication checks both journal metadata and target vault.

A placement change cannot resume old admin flows. Ordinary auth may atomically
retire them while preserving deadlines and cleanup journals; it does not publish
old credentials or extend their TTL. Keep legacy storage until its maximum
lifetime has drained. See [placement and sessions](../product-admin/placement-and-sessions.md)
for canonical URLs, unavailable-page recovery and coordinated upgrades.
