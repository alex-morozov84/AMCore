# Place product administration and choose its session boundary

Use path mode for one shared website/admin login. Use a separate HTTPS hostname
when a buyer and an administrator must stay signed in independently.
Organization membership and permissions still control access on the API.
The public login form does not grant administrative access.

See [local panel hostnames](../operations/local-stands.md#local-panel-hostnames) for managed stands.
For review on a second device, use the [Wi-Fi preview](../operations/local-stands.md#review-a-preview-from-a-phone-on-the-same-wi-fi).
Check the printed panel address and its session on the same stand as the portal.

When replacing the site header, [keep one session boundary and one time provider](account-menu-and-profile.md#upgrade-a-custom-header).
Leave the staff login destination and staff account actions in the administration shell.

## Public addresses

The checked-in source is `packages/shared/src/config/product-admin.json`:

```json
{ "version": 1, "mode": "path", "alias": "manage" }
```

For a separate administration host, set `"mode": "host"` and keep the alias. The file holds no
hostname: the host comes from `PRODUCT_ADMIN_ORIGIN` at runtime (step 3 below).

With website `https://shop.example.com`, the default Russian addresses are:

| Journey          | Path mode                      | Host mode, `https://manage.shop.example.com` |
| ---------------- | ------------------------------ | -------------------------------------------- |
| Login            | `/ru/manage/login`             | `/ru/login`                                  |
| Organizations    | `/ru/manage/organizations`     | `/ru/organizations`                          |
| Own keys         | `/ru/manage/settings/api-keys` | `/ru/settings/api-keys`                      |
| Sessions         | `/ru/manage/settings/sessions` | `/ru/settings/sessions`                      |
| OAuth completion | `/ru/manage/auth/callback`     | `/ru/auth/callback`                          |
| Account security | `/ru/manage/account/security`  | `/ru/account/security`                       |
| Pending MFA      | `/ru/manage/mfa`               | `/ru/mfa`                                    |
| Recovery         | `/ru/manage/forgot-password`   | `/ru/forgot-password`                        |
| Invitation entry | `/ru/manage/invite/accept`     | `/ru/invite/accept`                          |

Single-locale builds omit `/ru`. The physical Next route subtree remains
`apps/web/src/app/[locale]/(product-admin)/manage/` in both modes. The edge maps
public host-mode pages to that physical prefix; visitors cannot open the prefix
on either public host. Keep the standalone Next server behind the trusted edge.
Host mode returns 404 for that physical prefix; it does not redirect visitors.
Unknown staff page suffixes return 404. A missing organization uses the safe
unavailable page; streamed Next responses can already have HTTP status 200.

## Configure or move the administration area

For a [release update](../operations/updating-a-fork.md#check-for-losses-during-an-update), check incoming pages under the retained alias before regenerating the edge files.

1. Choose `path` or `host` and a lowercase, single-segment alias in the JSON source.
   Preflight an alias with `node scripts/check-product-admin-placement.mjs --alias=office`.
   Locale names, API/assets roots, route collisions and Console collisions are refused.
2. When changing the alias, move the entire physical `manage` directory to the
   selected alias in the same change. Keep route-group ownership and all children.
   Do not merely change a runtime environment variable or add a redirecting copy.
3. Set `FRONTEND_URL` to the exact canonical website origin on both API and web.
   For host mode, set `PRODUCT_ADMIN_ORIGIN` to the exact HTTPS admin origin on both.
   Set the same confidential `WEB_FRONTEND_CONTEXT_KEY` on both services, at least
   32 characters. Generate it, for example, with `openssl rand -hex 32`.
4. Run `node scripts/render-product-admin-edge.mjs --write`, then
   `node scripts/check-product-admin-placement.mjs`. Review the generated Caddy
   and nginx snippets under `docker/`. Path mode needs no separate-host mapping.
   After adding a public file in host mode, run
   `node scripts/render-product-admin-edge.mjs --check`. If it reports a stale
   snippet, run the regeneration command from the message and repeat the check.
5. Rebuild shared, API and web artifacts from the same source configuration.
   Deploy the matching edge mapping, runtime origins and confidential key together.
   Configure DNS/TLS and same-origin trusted-origin allowlists before exposing traffic.

```text
Placement source -> physical routes + generated edge -> matching API/web builds
                                                        |
Browser -> selected public hostname -> selected session -> API permission checks
```

Host mode requires different normalized hostnames for website, admin and any
separate Console host, regardless of port. `https://shop.example.com:443` and
`https://shop.example.com:9443` cannot isolate cookies and are rejected as separate
frontends. Origins include scheme and effective port; extra ports are not aliases.
Operations Console settings live separately in `packages/shared/src/config/admin-console.json`.
See [Console configuration](../operations-console/configuration.md) for its mode and alias.
Both areas share the served-locale list in `locales.json`. After changing that list,
regenerate both areas' edge files before rebuilding, as described in
[Choose the served locales](../frontend/i18n-and-errors.md#task-choose-the-served-locales).

## Set product access

Choose which sessions require staff status and which actions deployments may enable.
Record all three approved modes as literals in `apps/api/src/product/access.test-support.ts`.
Keep these expectations independent of the implementation, generated files and environment.
Change them only when the product owner changes the requirement.

### Choose staff admission

Set `productStaffAdmission` in `apps/api/src/product/staff-admission.ts`.

- `authenticated` keeps normal session checks on either a path or a host.
- `restricted` adds a current grant check on a separate staff host. A path such as `/manage`
  shares the site session. The API rejects that combination at startup, regardless of alias or Console mode.
  [Configure the host](#configure-or-move-the-administration-area) before switching.

For `restricted` implement `async check(db, userId)` on that object. Read the current grant for this user
and the intended scope through the supplied Prisma client, including inside a transaction.
Return `true` only for a valid grant. Return `false` for denial. Let read failures throw.
Avoid cached roles, writes and network calls. AMCore checks before issuing credentials,
before confirming publication (including exact replays), during session use and again
inside refresh. After revocation expect denial on the next check, even with the same token.
Expect 403 on initial denial, 409 on publication or refresh and 401 on a browser JWT request.
A grant read failure denies access. On 503 preserve the stored session for recovery.

This rule covers staff browser sessions only. Check each API operation's permissions
and organization separately, including requests from the site and direct clients.
To require a staff session too, check `principalBrowserBinding(principal)?.audience === 'staff'`
from `apps/api/src/core/auth/mfa/mfa-principal-binding.ts` on the original admitted JWT principal.
A copy loses the binding. Never trust a header or an added property.

When updating, trace every writer and reader of `staffSession` through guards, controllers and services.
Keep the original principal for the access check. Verify the actor still matches the operation.

- **Staff action on a separate host.** Require the original staff binding, current admission,
  permission for the operation and the correct organization. Test success, then denial with a copy,
  a site session, another organization and a revoked grant. Path placement shares the product session.
  Check permissions and organization there without requiring a staff session.
- **Personal browser-only action.** Require `principalBrowserBinding(principal)?.audience === 'product'`
  and ownership. Test the owner, a different user, staff, Console and a copy without evidence.
  Reject missing evidence on a browser-bound JWT. Its absence cannot identify a direct client.
  Allow direct JWTs or API keys only on operations whose own rules explicitly admit them.

### Limit signup and organization creation

In `packages/shared/src/config/product-access.json` set `signup` and `organizationCreation` independently.
They govern `AUTH_PUBLIC_SIGNUP_ENABLED` and `ORG_SELF_SERVICE_CREATION_ENABLED` respectively.

- `{"mode":"configurable"}` allows either value. Direct startup defaults to `true`.
- `{"mode":"closed","reason":"Invitation required"}` defaults to `false` and rejects
  every true value including `yes`. Each reason must be nonblank and safe to publish.
  Both actions may share the same reason.

Set both flags explicitly for API and worker. Direct startup rejects empty strings.
Reference Compose turns missing **and empty** values into `true`. Set each closed flag to `false`.
The organization setup CLI reads only the creation flag and uses the same direct defaults.
If the creation flag is empty, invalid or conflicts with the build,
`pnpm --filter api organization:setup -- status` returns `invalid_input` (exit 2) before connecting.
Check it on an [isolated installation](organization-establishment.md#deployment-prerequisites).

### Verify and deploy

1. Run `pnpm --filter @amcore/shared build` and `node scripts/check-shared-settings-fresh.mjs`.
   If they disagree, check the source choices, rebuild shared and repeat the check.
2. Run `pnpm --filter api test --runInBand --runTestsByPath src/core/auth/staff-admission.spec.ts src/env.snapshot.spec.ts src/env/product-access.spec.ts`.
   Compare a [product update](../operations/updating-a-fork.md#check-for-losses-during-an-update) even when tests pass.
   Exercise your actual grant with staff and ordinary accounts. Revoke it between login and
   confirmation, after confirmation and during refresh. Check refusal and recovery after a read failure.
   In an isolated test, make the grant read throw once, then retry with the same credential.
3. Before admitting traffic, verify an administrator can still enter. Deploy matching shared,
   API, worker, CLI, web and edge builds together. Keep old replicas out of traffic.
   [Check the effective policies](adoption.md#set-up-and-verify-team-access) and try both allowed and denied actions.
4. To roll back, retain explicit `false` values and restore a set that enforces every restriction.
   If none can, block the affected entry points until repaired.

## Session and account behavior

Check direct loads of Organizations and My API keys in the active locale.
The same item should be active before and after hydration. The staff host
hides the physical alias. Custom placements use their own public paths.
Account time follows the signed-in person across hosts. Return focus to a
previously open page to refresh its choice.

Path mode shares the website's session and browser binding cookies and the
associated backend session.
Logging out from the website or administration also logs out the other area.
Host mode uses `__Host-amcore_staff_session` and the matching
`__Host-amcore_staff_context` binding. Both use Secure, HttpOnly,
SameSite=Strict and Path=/ with no Domain attribute.
[Session deadlines](../auth/sessions.md#browser-session-lifetimes) depend on
the system role in either placement. Its Redis vault and refresh locks are separate
from website and Console vaults. Ordinary website logout preserves staff login;
ordinary staff logout preserves website login. Both preserve a Console session
on its own hostname. A Console in the website's
path shares the website session; website logout also logs out that Console.

The same person can use the same account or different accounts across hosts.
This does not create a second password or duplicate organization membership.
Both placement modes use the server's
[browser session policy](../auth/sessions.md#browser-session-lifetimes).
An organization administrator uses the ordinary profile. A platform
super administrator uses the platform profile on every surface.

Password reset revokes every backend session of that account. **Revoke other
sessions** keeps only the current backend session and revokes that account's
other sessions, including website, staff and Console sessions. Sessions belonging
to a different account are unaffected. These are broader account actions.
Previously admitted API requests may finish after logout or a permission change.
A denied page receives only the logout intent for its already-verified session.
It reuses request-memoized admission, without fetching the profile or adding a probe.
If current admission cannot be proved, sign-out is disabled; no unbound logout is sent.

The sidebar collapses to icons with localized tooltips. Dashboard comes first.
The website link is at the bottom and preserves the active language. Pages use
the available width; the account menu stays in the header. Active sessions use
the shared table surface; revocation still requires explicit confirmation.

## Login, invitations and safe recovery

An anonymous protected request opens the selected login and retains an allowlisted
page destination. Free registration is not offered on the admin login. Configured
Google, GitHub and Apple methods can sign in existing accounts. An ordinary admin
OAuth login cannot silently create a new account. Telegram remains link-only.
Provider callbacks and email destinations follow the selected frontend; see
[OAuth](../auth/oauth.md) and [invitations](../auth/invites.md).
[Passkeys](../auth/passkeys.md#turn-on-passkeys) use the portal RP ID in path mode.
A separate administration host can use its own RP ID or explicitly share a parent
domain with the portal. The exact origins and separate host sessions still apply.

External sign-in briefly shows “Completing sign-in…” and continues automatically.
Continue also works without JavaScript. The completion document keeps the chosen
language and posts to its selected same-origin endpoint. Its strict-origin policy
sends no ticket in Referer; other secret routes retain no-referrer. Keep the
[OAuth completion transport](../auth/oauth.md#how-oauth-login-works) and public edge headers
aligned when customizing routes. A definitive expired attempt returns to login;
invitation unknown-result recovery retains its established protocol.

Invitation-bound signup is available before membership, even when ordinary signup
is closed. Only accepting the invitation grants its intended membership. The API
checks invitation identity, current membership and permissions independently.
With restricted admission, ensure invitees can qualify for staff login before acceptance.
Do not require the very membership the invitation will grant.

After a server refusal, the unavailable page shows no organization name or tabs.
Use **All organizations** to open an explicit list, **Go to website**, or **Log out**
to choose another account. Logout works without fetching the denied organization
or profile. A fixed-shop integration can hide the organization-list action.
The page explains whether logout also affects the website. It never silently
selects another organization to recover from a refused deep link.

## Existing installations and coordinated changes

Old organization and own-key page addresses issue 308 redirects to the configured
public admin address. Only supported list filters survive. Existing site login,
sessions and previously issued root email/invitation links retain their site flow.
New organization invitations target admin. Direct native API clients can retain
their existing token/cookie contract; the confidential web proof is not an auth grant.

Changing placement invalidates new frontend-bound invitation/token/OAuth state.
Finish or restart these journeys instead of moving bearer credentials in redirects.
Ordinary auth can atomically retire stale invitation projections without extending
their expiry or reopening a flow. Existing live-flow surface checks remain strict.
Keep legacy invitation storage until its maximum lifetime has drained.
Existing product vault records without an audience remain product-only; staff and
Console vaults require their own audience before reads, refresh or publication.

Deploy matching source, edge and environment atomically or stop affected traffic
while switching. A mismatched placement proof fails closed before auth effects.
For rollback restore the matching artifact/configuration set, not only the edge.
Do not share cookies with `Domain`, copy tokens across hosts, or expose the hop key.

## Local development and verification

Native web dev uses port 3002. Supply its runtime variables through the web process
or a gitignored `apps/web/.env.local`; Turbo does not load the repository `.env` for
web automatically. Keep API/web `FRONTEND_URL` and the confidential key identical.
The Compose web port is 3000. When using a native-development `.env`, explicitly
override both `FRONTEND_URL=http://localhost:3000` and
`WEB_TRUSTED_ORIGINS=http://localhost:3000` for `docker compose up`.

Use [managed stands](../operations/local-stands.md) for maintainer previews and
runtime checks. HTTPS stands use a test CA; ordinary browsers must separately
trust the API address to display API-hosted avatars. Production needs valid TLS.
Provider mocks alone cannot prove ID-token signature validation. Keep signed
protocol fixtures, browser callbacks, invitation publication and real-provider
registration checks distinct. A local protocol fixture is not a live Apple login.
