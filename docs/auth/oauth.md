# OAuth — Social Login & Account Linking

OAuth lets users sign in with accounts they already trust — Google, GitHub or Apple — without creating a separate password for ordinary unprotected accounts. Protected
accounts must also prove their local password and app or backup code. MFA requires the separately approved
[deployment activation](mfa-deployment.md).

---

## Supported providers

| Provider | Login | Link | Notes                                                      |
| -------- | ----- | ---- | ---------------------------------------------------------- |
| Google   | ✅    | ✅   | OIDC, PKCE, email + profile                                |
| GitHub   | ✅    | ✅   | OAuth 2.0, fetches verified primary email separately       |
| Apple    | ✅    | ✅   | OIDC, PKCE, `form_post` response, name only on first login |
| Telegram | ❌    | ✅   | Phone only, no email — can't be used for standalone login  |

**"Login"** — user can create an account or sign in using this provider alone.
**"Link"** — authenticated user can connect this provider to their existing account.

The table describes API/provider capability. The ordinary site login continues to
offer Google; product administration can offer configured Google, GitHub and Apple.
Ordinary admin login requires an existing account; invitation-bound signup can
create an account before membership, including when public signup is closed.
Membership and permissions are checked when the account opens a protected resource.

### Separate administration callbacks

Keep the same provider client/application identity for site and administration.
Register both exact browser callback URLs in that application's allowed URLs:
`https://shop.example.com/api/auth/oauth/google/callback` and
`https://manage.shop.example.com/api/product-admin/auth/oauth/google/callback`.
The existing `GOOGLE_CALLBACK_URL`, `GITHUB_CALLBACK_URL` and `APPLE_CALLBACK_URL`
remain the website callbacks. Admin callbacks are derived from
`PRODUCT_ADMIN_ORIGIN` and `/api/product-admin/auth/oauth/<provider>/callback`;
there is no separate admin client ID, secret or callback override.
GitHub.com supports multiple callback URLs in one OAuth application; see its
[registration update](https://github.blog/changelog/2026-08-14-multiple-redirect-uris-and-token-refresh-for-oauth-apps/).
Register exact URLs and disable wildcard matching. If a provider registration
cannot admit both URLs, resolve that registration before exposing admin OAuth;
do not substitute another client identity or forward cookies between hosts.
Replace `google` with the selected provider; Apple uses POST form_post. In path
mode both callbacks use the website origin, with the same distinct API prefixes.
The subsequent page callback is `/ru/manage/auth/callback` in path mode, or
`/ru/auth/callback` on the admin host. Do not register that page as the provider callback.

Telegram remains link-only. Its website `TELEGRAM_CALLBACK_URL` uses
`{FRONTEND_URL}/api/auth/oauth/telegram/callback`. Staff linking derives
`{PRODUCT_ADMIN_ORIGIN}/api/product-admin/auth/oauth/telegram/callback` in host
mode; path mode uses the website origin with that admin API prefix. Start linking
from the selected signed-in account. Do not add Telegram as a standalone login.

State and exchange tickets bind frontend, placement, callback, exact browser attempt
and allowlisted return destination. Login callbacks capture an account-version snapshot and create no session,
including invitation-bound login. Admin uses separate nonce/temporary cookies;
Apple's cross-site POST cookie remains restricted to its exact callback path.
GitHub sends S256 PKCE on new starts; pre-upgrade state retains its old exchange
contract until drained. Do not transfer a product cookie/token through a redirect.
Linking authenticates the selected account when the link starts. A protected
account also needs fresh local password and second-factor proofs. Its one-time
state retains the original family, security version and browser binding. The
callback rechecks that authority before committing attachment. Successful protected
linking requires a new sign-in; see [linking consequences](#after-successful-linking).
Revocation, expiry or a browser change refuses the link; a newer session cannot
replace the original authority. Telegram is link-only. See [placement and sessions](../product-admin/placement-and-sessions.md)
for hostname isolation, old links and coordinated deployment.

### Apple identity verification

Apple publishes token and signing-key endpoints, but no UserInfo endpoint.
AMCore builds the Apple profile from the identity token returned by code exchange.
The OAuth library requires that token and verifies its signature, issuer, client
audience and expiry before AMCore reads its claims. Plain JWT decoding is insufficient.
The signing algorithm follows Apple discovery and the library policy.

The profile uses the verified subject and optional email. Both boolean and string
forms of `email_verified` are normalized; the string `"false"` is unverified.
An absent email cannot satisfy an invitation's verified-email requirement.
The first `form_post` may also contain a display name. That name is display data,
not proof of identity. State, browser binding, PKCE and invitation checks still apply.

Sources: [Apple discovery](https://appleid.apple.com/.well-known/openid-configuration)
and [identity verification](https://developer.apple.com/documentation/signinwithapple/verifying-a-user).

---

## How OAuth login works

The browser checks for an active session or unfinished sign-in before contacting
the provider. If the callback attempt expired, return to sign-in and start a
new provider confirmation. The browser does not exchange an expired or missing
attempt's ticket again.

The flow involves three parties: your app, the user's browser, and the OAuth provider.

```
1. User clicks "Sign in with Google"
   │
   ▼
2. GET /api/v1/auth/oauth/google
   Backend generates:
   - state   (random 32 bytes, stored in Redis for 5 min)
   - PKCE code_verifier (random 32 bytes)
   - PKCE code_challenge = SHA-256(code_verifier)
   │
   ▼
3. Browser redirects to Google:
   https://accounts.google.com/o/oauth2/v2/auth
     ?client_id=...
     &redirect_uri=https://api.example.com/api/v1/auth/oauth/google/callback
     &scope=openid email profile
     &state=<random>
     &code_challenge=<hash>
     &code_challenge_method=S256
   │
   ▼
4. User sees Google's consent screen, approves
   │
   ▼
5. Google redirects to:
   GET /api/v1/auth/oauth/google/callback?code=...&state=...
   │
   ▼
6. Backend:
   - Validates state (retrieves from Redis, deletes after use — one-time)
   - Exchanges code for tokens (with PKCE code_verifier)
   - Resolves the provider profile through its verified protocol
   - Finds existing user by (provider + providerId) or email
   - Creates user if new
   - Captures account identity and security version, without creating a session
   - Issues a one-time login ticket bound to a short-lived browser nonce
   │
   ▼
7. Redirects to frontend:
   https://app.example.com/{locale}/auth/callback?ticket=...
   + sets a 60-second HttpOnly callback-binding nonce in refresh_token
   │
   ▼
8. Frontend exchanges ticket:
   POST /api/v1/auth/oauth/exchange
   Cookie: refresh_token
   Body: { "ticket": "..." }
   │
   ▼
9. Backend validates ticket + callback nonce + current account version
   Ordinary API clients receive credentials. Browser clients and protected
   accounts receive 202 with a restricted continuation, without ordinary access.
```

**PKCE** (Proof Key for Code Exchange) prevents authorization code interception attacks. The `code_verifier` is never sent to the browser — only the hash goes to the provider.

**State** is a one-time server-side nonce stored in Redis. In AMCore it is paired
with a short-lived browser binding cookie, so the callback is tied both to the
server-side flow state and to the browser that started the login/link flow. When Redis does not
answer in time the state and ticket steps answer `503`; see
[Authentication when Redis is slow or unavailable](redis-outage.md).

Exchange tickets contain 256 random bits. SHA-256 fingerprints correlate one-use tickets
with their retained browser attempt; they do not store or verify human passwords.
For direct API sessions, the HttpOnly/Strict refresh cookie carries a random 256-bit
session handle. The server stores its digest, not a password in that cookie.

**How `apps/web` adapts this (ADR-068).** The diagram above describes the
direct/native API transport. The reference web frontend uses its own
origin for browser requests and calls the API server-side. Provider authorization,
state, browser binding, PKCE and token verification still execute normally.

After a provider login callback, the browser briefly holds a callback-binding
nonce in a host-only HttpOnly/Strict cookie. It is not a refresh credential and
has no Session row. Site uses `refresh_token`; admin relays it as
`__Host-amcore_admin_oauth_refresh` with Secure and a 60-second lifetime. No backend
credential enters JavaScript, rendered props, JSON, local storage or telemetry.
The completed session requires both the selected SID cookie and its browser binding.

- Site `*_CALLBACK_URL` and the provider registration point to
  `{FRONTEND_URL}/api/auth/oauth/:provider/callback`. Admin callbacks use
  `{PRODUCT_ADMIN_ORIGIN}/api/product-admin/auth/oauth/:provider/callback` in host
  mode; path mode uses the website origin. Keep both registrations exact.
- Web start/callback routes proxy the API with redirects held server-side and
  relay its navigation/browser-binding cookies. Apple is POST-only; its separate
  SameSite=None/Secure nonce remains scoped to the exact frontend callback path.
- If an OAuth start or callback fails, the site and admin routes return to the
  login form for that area. Start a fresh sign-in from the form. Never replay
  the callback URL.
- The localized final `/auth/callback?ticket=...` is a public completion document,
  at `/ru/manage/auth/callback` for path admin or `/ru/auth/callback` on staff.
  It validates the selected frontend and bounded ticket syntax without reading
  identity, consuming tickets, refreshing, recovering or clearing sessions.
- The document renders a native form and “Completing sign-in…” with one Continue
  button. A small client leaf submits once; the same button works without JS.
  This new same-origin submission can send the Strict temporary cookie, which
  may be withheld from the preceding cross-site redirect chain.
- The form posts ticket and supported locale only to `/api/auth/oauth/complete`
  or `/api/product-admin/auth/oauth/complete`. Literal routes accept POST only,
  with an 8 KiB urlencoded body budget and no duplicate/unknown fields. Host and
  exact non-null Origin, including port, are checked before any credential,
  recovery, cleanup or upstream effect. No Referer or missing-Origin fallback.
- The admitted server-side operation exchanges the one-use ticket with the
  matching callback nonce and exact pending browser attempt. It retains the
  continuation before requesting credentials and stages the selected vault before
  publication. Protected accounts continue on the MFA page with local password
  and second-factor requirements. A provider identity never proves local MFA.
  The exchange redirects with 303 and clears the temporary cookie on success,
  including a redirect to MFA. On failure, the redirect keeps that cookie only
  for a `ContextRequestError` with status `429` or `503`. A `502` or a
  `SessionVaultUnavailableError` clears it. These rules apply after admission
  to the exchange handler. They do not change another host's session.
  A retained cookie does not make a ticket reusable. After a failure, respect
  any retry delay and start again from the local sign-in page.

```text
Provider -> BFF callback -> public completion document (no auth effects)
                                |
                      native same-origin POST
                                |
                   ticket/attempt check -> restricted continuation
                                |
                     local proofs when required
                                |
                     pending vault -> publication ->303 destination
```

Only the completion GET document uses `Referrer-Policy: strict-origin`: Referer
contains the origin, without the ticket/path, and the native POST retains the
exact Origin. A native form under no-referrer would send Origin null and fail.
Completion POST responses/redirects and other secret routes keep no-referrer.
Do not restore the default strict-origin-when-cross-origin on the document: it
would send its full URL in same-origin Referer. Preserve nonce CSP/form-action
self, no-store and noindex; verify these policies through the public edge.

A ticket expires after60seconds. Missing initial callback nonce, expiry or definitive
rejection returns to the selected login with a localized error. Start a new login.
A lost ordinary publication response can recover only its already published app
cookie, within the retained journal deadline, using the same ticket hash, pending
cookie and actual browser anchor. This status path never repeats exchange or
publishes a pending family. An unrelated ticket cannot adopt the selected session.
If recovery fails, start a new login; do not automatically repeat credential work.
Invited login retains the exact invitation attempt with the neutral browser intent.
The exchange rechecks its recipient, generation, continuation and expiry. A
protected account must provide its local password and second factor. The combined
confirmation validates the pending session without granting ordinary rights first.
One transaction confirms the handoff and publishes the family. Lost-response
recovery requires the same pending browser intent, anchor and invitation owner;
it cannot issue a second family.
See [invitation recovery](invites.md). Accepting membership remains a separate step.

Source: `apps/web/src/shared/api/bff/oauth-provider-proxy.ts`,
`oauth-cookie-relay.ts`, `oauth-completion-handler.ts`, `oauth-exchange-handler.ts`.

---

## Initiating OAuth login

**Endpoint:** `GET /api/v1/auth/oauth/:provider`

No body or auth required — just redirect the user's browser here.

```
GET /api/v1/auth/oauth/google
GET /api/v1/auth/oauth/github
GET /api/v1/auth/oauth/apple
```

The server redirects to the provider's consent screen. Your frontend just needs a link or button that points to this URL — in `apps/web`'s reference implementation, that's its own `/api/auth/oauth/:provider` proxy path (see the ADR-068 note above), not this URL directly.
Start the product BFF authorization from a page on the same origin. Opening the
BFF URL directly from another site does not initiate a new OAuth attempt.
The protected product start checks the remaining binding lifetime. If a new
binding is needed and the browser has no live pair or pending proof, the start
can create the binding before navigating to the provider. A callback uses
the binding of that attempt.

---

## The callback

**Endpoint:** `GET /api/v1/auth/oauth/:provider/callback` (redirect/query providers)
or `POST /api/v1/auth/oauth/:provider/callback` (Apple `form_post`)

This is only called by the OAuth provider — not by your frontend directly. The backend handles the token exchange and then redirects the browser to your frontend.

Most providers (Google, GitHub, Telegram) return via a top-level **GET** redirect
with `code`/`state` in the query string. **Apple** uses `response_mode=form_post`
and **POSTs** `code`/`state` (plus, on first login only, a `user` JSON) as a
cross-site form body — so the backend exposes both a GET and a POST callback that
share one handler. A cross-site POST does not carry a `SameSite=Lax` cookie, so the
Apple browser-binding nonce rides a separate `SameSite=None; Secure` cookie scoped to
the Apple callback path; all other providers keep the `SameSite=Lax` `oauth_state`
cookie. Each control does a distinct job: the single-use server-side `state` gives
request/callback correlation and replay resistance, the **binding cookie ties that
state to the browser that started the flow** (this is what prevents login-CSRF /
session-swap), and PKCE — where the provider supports it — protects code redemption.

After provider authentication, the callback returns a single-use ticket
(`?ticket=...`) and a temporary HttpOnly nonce. The API stores the ticket
under a SHA-256-derived Redis key for 60 seconds. Neither value grants a session.

Direct clients send the ticket and matching `refresh_token` nonce cookie to
`POST /api/v1/auth/oauth/exchange`. An ordinary independent client receives
credentials. A protected account must complete its restricted continuation.

The bundled app uses the [same-origin completion form](#how-oauth-login-works).
The web server handles the temporary cookie (`refresh_token` on the site,
`__Host-amcore_admin_oauth_refresh` on the admin surface) and exchanges the
ticket with the API. Browser-bound exchange returns `202` to the server for
continuation and publication. The API checks the callback nonce, the exact
browser attempt and the current account version. An exchange cannot adopt
another live session. Access and refresh tokens never appear in a URL.

See [CSRF Posture](./csrf.md) for the broader bearer-first CSRF policy and why
OAuth login needs browser-bound state in addition to the server-side `state`
record.

Production deployments should avoid logging query strings for OAuth callback
routes, because callback URLs still contain short-lived login tickets.

> **Note:** Login first requires a provider email, even for an already linked identity. After that check, the backend searches for an existing user by `provider + providerId` first, then falls back to email matching. Linking an existing account by email requires the provider to verify that email. An unverified email claim cannot create that link. Protected accounts must attach a new provider from a locally confirmed signed-in session; verified provider email alone cannot create that attachment. Ordinary admin login cannot create a new account; a validated invitation can permit it.

---

## Exchanging the login ticket

**Endpoint:** `POST /api/v1/auth/oauth/exchange`

```bash
curl -X POST https://api.example.com/api/v1/auth/oauth/exchange \
  -H "Content-Type: application/json" \
  --cookie "refresh_token=..." \
  -d '{"ticket":"..."}'
```

```json
{
  "user": {
    "id": "user_example",
    "email": "alex@example.com",
    "emailVerified": true,
    "hasPassword": false,
    "name": "Alex",
    "avatarUrl": null,
    "phone": null,
    "locale": "en",
    "timezone": "UTC",
    "createdAt": "2026-01-10T09:00:00.000Z",
    "lastLoginAt": "2026-01-12T10:00:00.000Z"
  },
  "accessToken": "eyJhbGci..."
}
```

The callback cookie binds the one-time identity ticket to this exchange; it does
not itself grant a session. An ordinary independent API client can receive the
credential response above with status `200` and a new `refresh_token` cookie.
Protected accounts and private browser admission receive
`202` with a restricted continuation instead. Finish the required local proofs and
exact publication before using ordinary credentials; see
[password and publication transport](mfa-foundation.md#password-and-publication-transport).

---

## List available providers

**Endpoint:** `GET /api/v1/auth/oauth/providers`

Returns only the providers that are configured (have valid env vars):

```bash
curl https://api.example.com/api/v1/auth/oauth/providers
```

```json
{
  "providers": ["google", "github", "apple", "telegram"]
}
```

Use this to dynamically show/hide OAuth buttons in the UI. The bundled
`apps/web` login/register pages do exactly that for Google: the button is
hidden unless this endpoint returns `"google"`, and the button links to the
same-origin BFF path `/api/auth/oauth/google` rather than to `apps/api`
directly.

---

## Account linking

Account linking lets an authenticated user connect additional OAuth providers to their account. Login-capable linked providers can be used for sign-in. Telegram remains link-only.

### When to use linking

- User registered with email+password, now wants to add "Sign in with Google"
- User signed in with Google, wants to also connect their GitHub
- Adding Telegram to get phone verification

### How to link

**Endpoint:** `GET /api/v1/auth/oauth/:provider/link`

Requires a valid JWT — the user must already be logged in.

A browser navigation cannot add a Bearer header. Do not place a token in a
link or query string to work around that limitation.

The bundled product-administration browser flow uses
`/api/product-admin/auth/oauth/:provider/link`. Its BFF validates the mutation
origin, loads the selected session and supplies Bearer credentials and browser
binding server-side. Retain the selected frontend's exact callback registration.

A custom direct client must explicitly authenticate the start request, retain
the returned browser-binding cookie and follow the provider redirect in that
same browser flow. The API request contract is:

```http
GET /api/v1/auth/oauth/google/link
Authorization: Bearer <access-token>
```

The flow is identical to regular OAuth login, except:

1. Redis stores `mode: "link"` and the account ID. Protected linking also captures the original session authority with a five-minute deadline.
2. The callback attaches the provider without creating a session. Protected linking rechecks current authority and local proof freshness under the account lock.
3. Protected accounts return to the selected frontend's localized `/login?linked=google`.
   Ordinary accounts retain their linked-accounts destination. See the outcome below.

### After successful linking

For a protected account, provider attachment advances the account security version
and revokes previous sessions and pending continuations in the same transaction.
The source session is revoked too. Factor identity, accepted TOTP step and backup
codes remain unchanged. A failed transaction rolls both attachment and revocation
back. Replaying a consumed callback does not issue another session or renew proofs.

The callback returns to the selected frontend's login page. Sign in again and
complete the required local password and app or unused backup-code proof.
Linking creates no replacement session. An old browser/API session cannot refresh
or continue a pending action; another session cannot adopt that operation.
Ordinary unprotected linking keeps its existing session policy.

### Linking flow

```
Authenticated user wants to link GitHub
│
▼
GET /api/v1/auth/oauth/github/link  (with Bearer token)
Backend stores: { mode: "link", userId: "cm1abc...", provider: "github", ... }
│
▼
User sees GitHub consent screen
│
▼
Callback: /api/v1/auth/oauth/github/callback
Backend:
  - mode == "link" → attach GitHub account to user "cm1abc..."
  - If GitHub account is already linked to a DIFFERENT user → error
  - Protected success → revoke old authority → redirect to localized login
  - Ordinary success → existing linked-accounts destination
```

**Errors:**

| Code                           | HTTP | When                                                    |
| ------------------------------ | ---- | ------------------------------------------------------- |
| `OAUTH_ACCOUNT_ALREADY_LINKED` | 409  | That provider account is already linked to another user |

---

## Provider-specific notes

### Google

- Uses OIDC discovery (auto-fetches config from `accounts.google.com`)
- Scopes: `openid email profile`
- Email can be absent; `emailVerified` follows the provider claim, never an assumed `true`
- Required env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`

### GitHub

- New GitHub.com authorization starts use S256 PKCE; legacy pending states retain
  their earlier exchange contract until expiry. See the
  [GitHub authorization contract](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps).
- Scopes: `read:user user:email`
- Email may not be in the main profile response — the backend makes a second call to `/user/emails` to find the verified primary email
- Required env: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`

### Apple

Apple is the most complex provider due to Apple's strict requirements.

- Uses OIDC with PKCE
- Response mode is `form_post` — Apple **POSTs** back to the callback (not a GET
  redirect). The backend handles this on `POST /api/v1/auth/oauth/apple/callback`;
  browser binding uses a dedicated `SameSite=None; Secure` cookie (see [The callback](#the-callback))
- The client secret is a JWT that must be **generated dynamically** (not a static string)
- **Name is only sent on the very first authorization,** in the form_post `user`
  field (never in the ID token or userinfo). The backend reads it on first login and
  stores it as the display name; later logins reuse the stored name.
- Required env: `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_CALLBACK_URL`

### Telegram

Telegram is link-only because it doesn't provide an email address — only a phone number.

- Uses OIDC: scopes `openid phone`
- The phone number comes from the ID token as `phone_number`
- When linking, the phone is saved to the user's `phone` field (globally unique)
- Can't be used for standalone registration — you'd have no email for notifications
- Required env: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CALLBACK_URL`

---

## Adding a new provider

A provider extension needs backend configuration, profile validation and
frontend integration. Backend registration alone does not add a browser button
or extend the BFF provider allowlists.

**1. Implement `OAuthProvider`** in
[`core/auth/oauth/providers/<name>.provider.ts`](../../apps/api/src/core/auth/oauth/providers/).
The [interface](../../apps/api/src/core/auth/oauth/providers/oauth-provider.interface.ts)
has three methods: `getAuthorizationURL`, `exchangeCode` and `getUserProfile`.
Use [GitHub](../../apps/api/src/core/auth/oauth/providers/github.provider.ts)
or [Google](../../apps/api/src/core/auth/oauth/providers/google.provider.ts) as an
implemented reference, after reading the selected provider's current protocol.

- Preserve the supplied one-time state. Implement the matching PKCE challenge
  and verifier exchange when supported; receiving a verifier does not apply PKCE automatically.
- Validate provider responses and identity proofs. Use the provider's stable subject
  as `providerId`; email is not a substitute.
- Set `emailVerified` only from validated provider evidence. Missing or false
  claims must not become `true`; they cannot authorize automatic email linking.
- Return a profile satisfying the shared `OAuthUserProfile` contract. Its `phone`
  field is optional and nullable (`phone?: string | null`).
  Never substitute constant access tokens or placeholder identities in runtime code.
- Keep browser-state, ticket, account-link authority and publication policy in
  their existing owners. A provider must not bypass those controls.

**2. Register it behind config** in
[`oauth-provider.factory.ts`](../../apps/api/src/core/auth/oauth/providers/oauth-provider.factory.ts).
Add a `tryRegister…()` that reads the env vars and **registers only when they are
all present**, then call it from `registerProviders()`. This is what makes the
provider config-driven: an unconfigured provider is simply absent from
`GET /auth/oauth/providers`, and requesting it returns
`400 OAUTH_PROVIDER_NOT_CONFIGURED` from the factory (the `:provider` route
param is validated there — no separate allowlist to update). If the provider
uses `response_mode=form_post`, also add it to `isFormPostProvider()` in
[`oauth-binding-cookie.ts`](../../apps/api/src/core/auth/oauth/oauth-binding-cookie.ts)
so the POST callback and `SameSite=None` browser-binding cookie are selected.

**3. Extend persisted provider identity.** Add the provider to the Prisma
`OAuthProvider` enum in
[`user.prisma`](../../apps/api/prisma/user.prisma), with a new migration and
regenerated client. Review stored identity mapping and rollback constraints;
factory registration cannot make a new enum value persistable. Also extend the
factory's `callbackUri()` mapping for the website callback.

**4. Declare the env vars** in the env schema's OAuth section
([`oauth.env.ts`](../../apps/api/src/env/schema/oauth.env.ts)): add the keys as
`optionalEnvString()` / `optionalEnvUrl()`. Then add a `requireAllIfAny('Discord
OAuth', [...])` group in
[`provider-rules.ts`](../../apps/api/src/env/schema/refinements/provider-rules.ts)
so a partially-configured provider fails fast at startup rather than at the first
login. Mirror them in [`.env.example`](../../.env.example).

**Login vs link-only.** Login requires a provider email, including for an
already linked identity. Without it, the callback returns `400 OAUTH_EMAIL_REQUIRED`
before account lookup. Explicit authenticated linking follows its separate branch
and can accept a provider without email. Telegram therefore remains link-only.
One-time state, browser binding and ticket handling remain centrally owned.
PKCE URL construction and code exchange remain provider responsibilities.
Review web provider allowlists, login/link buttons, callback method and cookie
relay before exposing the extension. Add focused provider tests using the
existing `*.provider.spec.ts` patterns; do not run against a live provider merely
to validate a documentation change.

## What user data is collected

All providers are normalized to the same profile shape before the user record is created or updated:

```typescript
{
  providerId: string // Provider's internal user ID
  provider: string // "google" | "github" | "apple" | "telegram"
  email: string | null // null for Telegram
  emailVerified: boolean
  displayName: string | null
  avatarSourceUrl: string | null // provider-hosted picture; copied once into our storage, never stored
  phone?: string | null // optional; Telegram supplies this field
}
```

The reference login flow stores the provider identity in `OAuthAccount`. It does not populate its optional provider-token columns. Calling provider APIs later needs a separate token-storage and permission design.

### Profile pictures

AMCore never stores or serves a provider picture URL. The API copies the provider picture once
into its own public storage (see [media](../media/README.md)), and only when a sign-in creates the
account or links this provider to an existing account by email. Linking a provider on purpose from
account settings does not copy. The user must have no avatar and the provider must return
`avatarSourceUrl`. The copy runs after the sign-in response is decided, and is best-effort. Sign-in success does not prove avatar storage. It is not retried: a failed copy leaves the user without an avatar, and the user
can upload one. A repeat sign-in never copies again, so an avatar the user removed stays removed,
and the copy never replaces an avatar the user uploaded.

The download is a server-side request to a URL that a third party supplied, so it is restricted:

- `https` only, on an explicit host allow-list (`*.googleusercontent.com`,
  `avatars.githubusercontent.com`), no credentials or custom port. Add a host in
  `oauth-avatar-source.ts` when a new provider returns a picture URL.
- No redirect is followed, the wait is limited to 5 seconds, and the body is read only up to the
  avatar upload size limit.
- Only JPEG, PNG and WebP are accepted. The media pipeline then checks the image content itself.

Each attempt logs one `oauth avatar rehost` line with the result (`stored`, `skipped`, `failed`) and
a failure class, never the URL.

---

## OAuth errors

| Code                            | HTTP | When                                                       |
| ------------------------------- | ---- | ---------------------------------------------------------- |
| `OAUTH_STATE_INVALID`           | 400  | State missing, expired (>5 min), or already used           |
| `OAUTH_PROVIDER_ERROR`          | 502  | Provider returned an error or unexpected response          |
| `OAUTH_EMAIL_REQUIRED`          | 400  | Login: provider returned no email                          |
| `OAUTH_PROVIDER_NOT_CONFIGURED` | 400  | Provider is not set up (missing env vars)                  |
| `OAUTH_ACCOUNT_ALREADY_LINKED`  | 409  | Linking: that provider account belongs to a different user |

## Public signup and invited sign-in

Respect [product limits and separate staff admission](../product-admin/placement-and-sessions.md#set-product-access) during provider login.

`AUTH_PUBLIC_SIGNUP_ENABLED=false` prevents creation of new ordinary OAuth
accounts while preserving existing-account login. A validated invitation can
permit new-account creation for the matching canonical provider email. Provider
email/linking verification rules apply; Telegram remains link-only. OAuth callback
never grants organization membership: a verified recipient explicitly accepts
the inspected invitation afterwards.

The bundled web server starts invited OAuth with a scoped continuation and
paired handoff proof. The API binds the invitation, attempt and provider in
server state. The provider URL never carries the private invitation proof.

1. The callback binds the provider identity and invitation intent to the ticket.
2. The BFF exchanges the ticket and matching nonce for a restricted `202`
   continuation. Complete any required local password and MFA proofs.
3. The BFF stages the exact session. The API confirms the invitation handoff
   and publishes its family in one transaction through
   `POST /auth/browser-publications/invitation-confirm`.
4. The BFF checks the browser and invitation owner, then sets the session
   cookie. A later browser acknowledgment cannot replace the API transaction.

**Legacy compatibility.** An older invitation ticket tied to an existing
session can return `200` with `accessToken` and `invitation` correlation data.
Its separate handoff confirmation cannot publish a current browser session.
See [combined publication](mfa-foundation.md#browser-adapter-contract) and
[invitation authentication](invites.md#scoped-signup-and-authentication)
for headers, endpoints, deadlines and recovery. Ordinary OAuth retains its
existing destinations and cookie/nonce/ticket protections.
