# Sessions

Each completed sign-in starts an independent refresh-token family. Each Session row is
one token generation with descriptive request metadata, not a verified device
or an activity history.

---

## How sessions work

Completed sign-in creates a **session** in the database. A login `202` is
a restricted continuation, not this completed result:

```
Session {
  id:           "sess_abc123"
  userId:       "cm1abc..."
  refreshToken: "<SHA-256 hash of the raw token>"
  userAgent:    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)..."
  ipAddress:    "192.168.1.1"
  expiresAt:    "2024-03-27T10:00:00.000Z"  ← 7 days from now
  createdAt:    "2024-03-20T10:00:00.000Z"
}
```

For a direct API client, the raw refresh token is sent as an `httpOnly` cookie.
The session record only holds the hash — even if someone got direct database
access, they couldn't reconstruct the raw token.

`apps/web` uses ADR-068's BFF session vault. The browser sends the opaque
`amcore_session` cookie and the `amcore_browser_context` binding. The Next.js
server holds the backend refresh token in Redis and sends it to the API on
server-to-server calls. The product session and binding cookies use
`SameSite=Lax`, so a top-level GET to the portal can carry them when opened from
another site. Both cookies must be present and pass server checks.

The product binding cookie expires 14 days after creation. Its date does not
move when the browser reuses the binding. The product session cookie expires
at the earliest of its server session deadline, seven days after issuance, and
the binding deadline. Refresh and repeated delivery of the same session keep
that original browser deadline.

If the browser can still prove its session, opening the portal follows normal
admission and refresh. If it has lost the binding, open the ordinary sign-in
form. The first submission may prepare a new binding and show the form again.
Submit the password again and complete MFA when required. Site data can remain
in place. A temporary `503` means the check is unavailable. Retry once the
service recovers.

The web server schedules access-token refresh from the expiry in each token issued
by the API. When 30 seconds or less remain, a protected request enters the normal
refresh flow. The web server reads the token expiry for sessions already in Redis,
even if the stored estimate differs. If it cannot read the expiry from a retained
token, it uses the same refresh flow after checking the session binding. The API
still verifies the token and decides whether to grant access.

One user can have many sessions. They're fully independent — a session is one
login's refresh-token lineage, not "one per device": logging in twice on the
same device (a second browser profile, an incognito window, a repeated
manual login) creates a second, independent session, and a single browser
session can itself later carry an approximate location alongside its device
info (see [Listing active sessions](#listing-active-sessions)).

UA/IP are captured when registration or completed password/OAuth admission
issues credentials, and on each refresh generation. The OAuth identity callback
alone does not issue a session. The bundled BFF preserves current visitor UA; missing UA is null.
Stored IP uses an opt-in peer-verified visitor claim when configured, otherwise
req.ip/socket fallback. See [GeoIP setup](../operations/geoip-setup.md#capturing-visitor-ip-through-the-bff).
The password limiter also uses the peer-verified visitor IP when configured.
Descriptive session metadata does not grant authorization or change global
Fastify proxy trust or audit-IP policy. Historical Node UA/internal peer IP is not
backfilled; its original visitor metadata cannot be reconstructed reliably.

Open portal tabs recheck the current user after the standard password form
confirms sign-in or the account menu confirms sign-out. See [Personal data and session changes](../frontend/api-consumption.md#personal-data-and-session-changes).

## Product administration placement

Path placement shares the website's `amcore_session`. Separate-host placement uses
`__Host-amcore_staff_session` and `web:staff-session:v1:*` with `audience: 'staff'`.
Cookie, vault, lock, refresh and publication boundaries all follow server-selected
context. A copied product cookie cannot become staff authority. Ordinary logout
only retires the selected session; account-wide revocation and password changes
have broader consequences. See [placement and sessions](../product-admin/placement-and-sessions.md)
for exact addresses, configuration, legacy compatibility and safe denial recovery.

The web OAuth completion document never reads or publishes a session. Its native
same-origin POST performs the existing ticket/refresh-family exchange and clears
the temporary Strict cookie. The opaque app session keeps its selected audience.
See [OAuth completion](oauth.md#how-oauth-login-works) for privacy and recovery.

## Operations Console host mode

The optional Operations Console host has a separate browser-session audience.
It uses `__Host-amcore_console_session` to select the session and
`__Host-amcore_console_context` to verify its browser binding. The `__Host-`
prefix requires `Secure`, `Path=/`, and no `Domain`. These host-only cookies
stay on the Console host. The session identifier resolves in Redis keys under
`web:console-session:v1:*`, whose entries persist `audience: 'console'`.

The product `amcore_session` and `web:session:v1:*` remain unchanged. Neither
side reads the other cookie or namespace. Console admission is additionally a
live `SUPER_ADMIN` policy probe on every protected request, so a role demotion
takes effect on the next request even when the stored access token is still
within its normal lifetime. Confirmed Console logout ends the selected session.
The stale cookie no longer grants access.

If the Console shows **Sign-out was not confirmed**, use **Retry sign-out** when
the button is available. The Console checks the original receipt and can retry
only for the session that started it. A later session keeps its own access.
If the message appears by itself, the result is still unconfirmed and the
Console offers no retry for that receipt.

---

## Token rotation

If the refresh transaction exceeds its execution deadline, the API returns
`503 REFRESH_TRANSACTION_TIMEOUT` without issuing new credentials. The web app
keeps the session and does not automatically retry the refresh.

Web API handlers that use `authFailureResponse`, including the authenticated proxy,
return the same error code if they receive it before their own deadline. If
their deadline expires first, they return `503 SERVICE_UNAVAILABLE`. Server-side
calls through `resolveAuthHeader` report authentication as unavailable even if
they receive the specific timeout before their deadline.

When `POST /auth/refresh` successfully rotates a token, the API revokes the
old refresh token and issues a new one.

```
Day 1:  Login → refresh_token = "abc123..."
Day 3:  Refresh → old "abc123..." revoked → refresh_token = "xyz789..."
Day 5:  Refresh → old "xyz789..." revoked → refresh_token = "qrs456..."
```

Rotation limits reuse; it does not guarantee a short theft window. A stolen
current token can be used before the legitimate client rotates it. Protect raw
tokens in transit, cookies, server-side vaults and backups.

Revoked refresh tokens are kept briefly in the session family so the backend can detect replay. If a rotated token is used again, the whole token family is invalidated and the current session is signed out.

---

## Refresh the access token

**Endpoint:** `POST /api/v1/auth/refresh`

No body needed — the refresh token is read from the `refresh_token` cookie.

```bash
curl -X POST https://api.example.com/api/v1/auth/refresh \
  --cookie "refresh_token=abc123..."
```

**Success response** `200 OK`:

```json
{
  "accessToken": "eyJhbGci..."
}
```

A new `refresh_token` cookie is set with the rotated token.

**Errors:**

| Code                          | HTTP | When                                                                                                 |
| ----------------------------- | ---- | ---------------------------------------------------------------------------------------------------- |
| `TOKEN_INVALID`               | 401  | Present token not found, reused or expired                                                           |
| `UNAUTHORIZED`                | 401  | Refresh cookie missing                                                                               |
| `SESSION_CHANGED`             | 409  | Internal family/account/browser authority changed; do not refresh again or select another credential |
| `REFRESH_TRANSACTION_TIMEOUT` | 503  | The rotation transaction exceeded its execution deadline. The API issued no new credentials.         |

---

## Listing active sessions

**Endpoint:** `GET /api/v1/auth/sessions`

Paginated list. Accepts the canonical pagination query parameters:
`?page=N&limit=M` with `1 ≤ page` and
`1 ≤ limit ≤ 100`; both default to `page=1, limit=20` if omitted.
Sessions are ordered newest first (`createdAt DESC, id ASC`) so page
boundaries are deterministic.

```bash
curl 'https://api.example.com/api/v1/auth/sessions?page=1&limit=20' \
  -H "Authorization: Bearer eyJhbGci..."
```

**Success response** `200 OK`:

```json
{
  "data": [
    {
      "id": "sess_abc123",
      "userAgent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36...",
      "ipAddress": "81.2.69.142",
      "location": { "city": "London", "countryCode": "GB" },
      "createdAt": "2024-03-20T10:00:00.000Z",
      "current": true
    },
    {
      "id": "sess_def456",
      "userAgent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)...",
      "ipAddress": "10.0.0.5",
      "location": null,
      "createdAt": "2024-03-18T14:22:00.000Z",
      "current": false
    }
  ],
  "total": 2,
  "page": 1,
  "limit": 20
}
```

The `current: true` flag marks the session being used for this request. The
backend determines that from the request's `refresh_token` cookie, not from the
JWT alone. In `apps/web`, the dedicated BFF handler for
`/api/auth/sessions*` therefore attaches both `Authorization: Bearer ...` and
`Cookie: refresh_token=<vault token>` on its server-to-server call. The generic
`/api/[...path]` proxy intentionally never forwards browser cookies. Revoked or
expired refresh tokens are not listed here.

`location` is an approximate, nullable city/country derived from the stored
`ipAddress` via an optional local GeoIP database — `null` whenever GeoIP is
disabled, the database has not loaded, the address is private/reserved, or
there is no match. It never affects whether auth, listing, or revocation
work. See [GeoIP setup](../operations/geoip-setup.md) for deployment guidance. `city` is resolved server-side in the caller's
`Accept-Language` when its complete value is an enabled locale code. Otherwise it uses
the build's `DEFAULT_LOCALE`. This endpoint does not negotiate a weighted language list;
a direct API client that wants a specific language sends one enabled code.

Settings keeps the existing session rows readable while refreshing its list
after a revocation. The table exposes `aria-busy` while the request is pending;
the result updates when the request completes.

The optional Console also displays this metadata; see the
[session presentation](../operations-console/users.md#manage-sessions).

---

## Revoking a specific session

**Endpoint:** `DELETE /api/v1/auth/sessions/:sessionId`

```bash
curl -X DELETE https://api.example.com/api/v1/auth/sessions/sess_def456 \
  -H "Authorization: Bearer eyJhbGci..."
```

You can only revoke your own sessions. Attempting to delete someone else's session returns `404`.
Revocation closes the selected row's complete refresh family, including rotated
token rows. Stored family authority remains retired, so deleting rows cannot
restore protected access or its session-derived continuations.

**Success response:** `204 No Content`

---

## Revoking all other sessions

**Endpoint:** `DELETE /api/v1/auth/sessions`

Signs out all devices except the current one. Useful for "sign out everywhere" functionality.

```bash
curl -X DELETE https://api.example.com/api/v1/auth/sessions \
  -H "Authorization: Bearer eyJhbGci..." \
  --cookie 'refresh_token=<current-refresh-token>'
```

**Success response:** `204 No Content`

The backend retains the refresh cookie's complete current family. A missing cookie
makes this operation a no-op. An unknown, revoked, expired or foreign keep-token
returns `409 SESSION_CHANGED` before revocation. Do not retry through another
credential. Other families retire without an account version change; a separately
authorized new login remains possible.

As with the list endpoint, `apps/web` uses dedicated BFF handlers for session
revocation so the backend can still identify the current session from the
vault-held refresh token. Product code should call the same-origin
`/api/auth/sessions*` paths from the browser, not `apps/api` directly.

---

## Admin session management

A `SUPER_ADMIN` can view and revoke **another user's** sessions directly
through the following API routes.

The optional Console provides the same operations through its Sessions panel:
[Operations Console → Users](../operations-console/users.md#manage-sessions).

| Endpoint                                             | Purpose                                                                                                                                                                               |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/admin/users/:id/sessions`               | Paginated active sessions for the target user. Same envelope shape as the self-service list, plus an opaque `sessionId` (never the physical row id or a token hash) in place of `id`. |
| `DELETE /api/v1/admin/users/:id/sessions/:sessionId` | Revoke one session. `204` even if it was already inactive (idempotent); `404` if it never belonged to that user.                                                                      |
| `DELETE /api/v1/admin/users/:id/sessions`            | Revoke every active session for that user. Always `204`, even with zero active sessions.                                                                                              |

Each admin list item contains `sessionId`, nullable `userAgent`, `ipAddress`
and `location`, nullable `lastAuthAt`, and ISO `createdAt`/`expiresAt` timestamps.
`sessionId` stays stable across refresh rotation. `createdAt` is the current
token generation's issue time; `lastAuthAt` is password/login authentication
freshness, not last activity. There is no `current` flag in the admin view.
Pagination defaults to page 1 / limit 20, with a maximum limit of 100; `total`
counts active families across all pages. Reads use `Cache-Control: private,
no-store`. Send `Accept-Language` for city localization:

```bash
curl 'https://api.example.com/api/v1/admin/users/<target-user-id>/sessions?page=1&limit=20' \
  -H 'Authorization: Bearer <super-admin-access-token>' \
  -H 'Accept-Language: en'
```

Use the returned admin `sessionId`, not a self-service row `id`, to revoke one:

```bash
curl -i -X DELETE 'https://api.example.com/api/v1/admin/users/<target-user-id>/sessions/<session-id-from-list>' \
  -H 'Authorization: Bearer <super-admin-access-token>'

curl -i -X DELETE 'https://api.example.com/api/v1/admin/users/<target-user-id>/sessions' \
  -H 'Authorization: Bearer <super-admin-access-token>'
```

Both return `204` without a response body on success. A `403 STEP_UP_REQUIRED`
requires re-authentication with the operator's own password at
`POST /api/v1/auth/step-up`; direct API clients use its returned access token
when retrying only after completed proof. Protected accounts can receive `202`
with missing second-factor proofs; that result is not permission to retry the
admin action. OAuth-only accounts without a password receive
`403 STEP_UP_METHOD_UNAVAILABLE`.
A `404` on revoke-one means the family is absent or does not belong to the
target; invalid IDs/pagination return `400`, missing bearer credentials or
API keys return `401`, insufficient system role returns `403`, and privileged
mutation throttling can return `429`. Do not repeatedly retry a terminal
freshness or authorization error.

Both `DELETE` routes require step-up (a recently re-authenticated admin
session) and reject a target equal to the admin's own account — an admin
manages their own sessions through the self-service endpoints above, not
these. Revocation blocks future refresh. Browser and protected-account
credentials fail their next current-family authority check. Only never-protected
independent clients retain the residual lifetime of already issued JWTs
(default 15 minutes, configurable via `JWT_ACCESS_EXPIRATION`).
Every successful list read is itself audited (`admin.user.sessions_viewed`,
bounded page/limit/result-count metadata only — no IP/user-agent/location
values), hidden from Audit browsing by default the same way
`admin.audit_logs.viewed` is; revoke actions are audited as
`admin.user.session_revoked` / `admin.user.sessions_revoked`.

---

Organization `/switch` does not renew this residual access: its JWT retains the
parent's expiry, including repeated exchange. Preserved `sid` supports existing
FreshAuth checks but is not live-session introspection. Common privilege admission
also checks current primary role before every privileged bypass, independently of
whether the original session was cleaned up. Ordinary login/refresh/step-up retain
their own issuance lifetime.

## When sessions are automatically invalidated

Password reset commits password, token consumption, account security version and
existing family/session revocation together. Physical cleanup follows the commit; current user reads use the primary database. A follow-up failure can leave an error response
after the change. Revoked rows can remain if cleanup fails; a new sign-in after
the reset survives that cleanup.
Try ordinary sign-in with the chosen password, then inspect/revoke sessions if
needed. Do not replay the consumed link. See [completion failures](email-auth.md#completion-and-session-failures).
Already issued JWTs for never-protected independent clients retain their ordinary
expiry. Browser and protected credentials also require the current account version.

A password change commits the new hash, revokes previous sessions, and retires
outstanding password reset links in one transaction. The new browser login
survives cleanup of the revoked sessions. Already issued JWTs for never-protected
independent clients retain their ordinary expiry.

The change records a security notification after commit. If the process stops
before recording it, the password can change without a notification. An
unverified email address receives no email. The account still receives the
in-app notification when recording succeeds.

Sessions don't just expire — they can be invalidated by specific events:

| Event                                                                | What gets invalidated                                                                               |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [Password change](email-auth.md#change-a-password-from-your-profile) | All browser sessions, including the current one                                                     |
| Password reset                                                       | All sessions (every device signs out)                                                               |
| Protected OAuth linking                                              | All previous sessions and pending continuations; [sign in again](oauth.md#after-successful-linking) |
| Session revoked by user                                              | That specific session only                                                                          |
| "Sign out everywhere"                                                | All sessions except current                                                                         |
| Logout                                                               | Current session only                                                                                |
| System-role change                                                   | All sessions of the affected user                                                                   |
| Admin-revoked session                                                | That specific session only                                                                          |
| Admin-revoked all sessions                                           | All sessions of the target user                                                                     |
| Session token expired (default 7 days)                               | Refused by expiry checks; physical rows swept by the cleanup job                                    |

A **system-role change** (e.g. a `SUPER_ADMIN` promotion or demotion via the
admin API) revokes **all** of the target user's sessions, so they must
re-authenticate. The role, account security version, revocation and audit commit
together. Audit failure rolls back the change. Later physical cleanup can fail
without restoring authority, and preserves new sign-ins after the commit.
This pairs with the system-role freshness check
([rbac.md](./rbac.md)): a demotion loses privileged access on the next request,
and a promotion cannot silently elevate an existing refresh session — it requires
a fresh login.

---

## Step-up re-authentication

Legacy credentials without family claims use their token row's `lastAuthAt`. Destructive
admin operations — system-role changes, admin session revocation and
`POST /admin/cleanup` — require
that timestamp to be recent (within `STEP_UP_MAX_AGE_SECONDS`, default 10
minutes). If it is stale, the request is rejected with `403 STEP_UP_REQUIRED`.

To refresh it, the user re-enters their password at **`POST /auth/step-up`**.
This updates **only the current session's** `lastAuthAt` — it does not create a
new session or rotate the refresh token. Importantly, a silent
`POST /auth/refresh` **preserves but does not renew** the window: refreshing your
access token does not count as re-authentication.

OAuth-only accounts (no password) cannot use password step-up and receive
`403 STEP_UP_METHOD_UNAVAILABLE`. Sessions created before this feature shipped
have a `NULL` `lastAuthAt` and must re-login (or step up) before performing a
guarded operation.

Family-bearing credentials use the stable family's primary proof instead of the
historical token row. Refresh can rotate or remove that old row without losing
the family's proof. A signed family ID never selects another family's proof;
revocation, expiry, version and browser checks still apply.

Protected-account admission uses the exact current family's primary and second-factor proof times.
When [Passkeys](passkeys.md) are enabled, a Passkey can supply the browser's primary proof.
Revocation without session termination leaves the published family open and removes the
revoked key's use as fresh proof. Each must satisfy the route window, capped
at ten minutes. A fresh committed backup-code proof can satisfy the second factor
without consuming another code. Missing proof types appear in
`details.requiredProofs`; a fresh legacy password timestamp cannot replace them.
Activation follows the [deployment procedure](mfa-deployment.md).

Password-only step-up updates only primary evidence. When MFA remains stale,
the protected path returns `202` with `kind: "proof_required"` and
`requiredProofs`, without an access token. It does not complete the protected
action. A `200` token retains the original family, security version, browser
binding marker and organization scope. No new session or refresh token is created.

---

## Nightly cleanup

The scheduled `cleanup` job removes expired Session rows daily at 02:00 in the
process time zone. It runs on worker/all roles through the scheduled-jobs
executor and singleton lock. A web-only API process does not run scheduled jobs.

Expiry checks refuse expired credentials independently of row deletion. Check
the job's recorded outcome and `schedule.cleanup_partial_failure` logs when
reclamation fails. Indexes support the expiry query; no throughput or
million-session completion guarantee follows from them. See
[scheduled jobs](../backend/scheduled-jobs.md) for roles and outcome monitoring.
