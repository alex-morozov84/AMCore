# Use passkeys in a fork

A passkey lets a person sign in with a device or credential manager. The device may ask for a
PIN, fingerprint, or face check. AMCore stores a public key. An account subject identifier
binds the key to one account and one relying party ID (RP ID), which is the domain of the key.

## Turn on passkeys

1. Apply the migrations and deploy compatible API, worker, and web images together.
2. Set `PASSKEYS_CONFIGURED=true` on API, worker, and web. Keep this setting after activation.
   The main database holds the active policy. An installation with the default `false`
   setting skips Passkey capability requests and browser library loading on ordinary sign-in.
3. Save a configuration in the trusted operator environment. Use the exact HTTPS origins
   accepted by the web and API. Include a nondefault port in the origin. Use domain names
   without scheme, path, or port for RP IDs.

   ```json
   {
     "registrationMode": "password",
     "sites": {
       "site": { "origin": "https://app.example.com", "rpId": "app.example.com" },
       "admin": { "origin": "https://staff.example.com", "rpId": "staff.example.com" },
       "console": { "origin": "https://ops.example.com", "rpId": "ops.example.com" }
     }
   }
   ```

4. In the deployed API package, run the compiled command with the actual database owner's
   connection. Use a protected operator environment to supply `DATABASE_URL`.

   ```sh
   node dist/cli/passkeys.js on /path/to/passkeys.json
   node dist/cli/passkeys.js status
   ```

   The result shows `enabled: true`, the policy generation, and the origins. Changes in this
   policy expire unfinished proofs. Check an existing password sign-in and create a passkey
   with a confirmed test account on each enabled surface.

Use `registrationMode: "passkey"` to require a key after email confirmation for public signup.
This changes public signup by email. The public signup setting still governs availability.
OAuth, invitations and administrator provisioning retain their own rules. In path mode the portal and product administration use the portal origin and RP ID.
For separate hosts, choose exact domains or explicitly set the same allowed parent domain as
both RP IDs for trusted portal and staff subdomains. Keep the two exact origins as separate entries.
Sessions and authorization remain separate across the two hosts. A separate Console host uses
its own RP ID and keeps its additional admission rules.

## Keep the setup suggestion on your home page

AMCore offers to set up a first passkey on the portal home page after a completed
password sign-in. This includes any required MFA. The suggestion requires a
confirmed email address, an active policy for this site, a supported browser and
an account with a password and no passkeys. It opens the existing setup in
**Account security**. **Not now** dismisses the card for 30 days for this account
in the current browser. With storage blocked, dismissal lasts until the browser reloads the page. The browser
stores an account ID and an expiry. Setup remains available from the account menu.

If you replace the dashboard, mount `PortalPasskeySuggestionMount` from
`@/_app/dashboard` on your portal home page after the usual session admission.
Pass the admitted `session.user`. The mount provides the current locale messages,
session binding and settings link. Use it on the portal only. You can omit the
mount to keep setup available exclusively from account settings.
For a custom home page, pass the ID of its heading as `dismissFocusId` and give
that heading `tabIndex={-1}`. The focus moves there when the user dismisses the card.

Check your fork with a confirmed test account. Sign in with a password and
finish MFA if required. Dismiss the card, reload, and confirm that the account
menu still opens **Account security**. In a separate browser session, add a
passkey and confirm that the card stops appearing. Turn the policy off and
check that the card disappears while access recovery and eligible revocation
remain available. With `PASSKEYS_CONFIGURED=false`, the mount skips the
passkey inventory request.

## Add, use, and revoke keys

1. Sign in, confirm your email and open **Account security**. Select **Add a passkey**, name
   the key and confirm it is you with your password or an existing passkey.
   For a protected account, enter a current app code or unused backup code when asked.
   Key management requires a second factor from the past ten minutes. If the code
   response is lost, select **Check result** before entering another code.
   After the code is accepted, the same form asks you to confirm your identity again.
   Re-enter your password or use **Already saved passkey** if the form offers a choice.
   Select **Confirm identity**. If you use an existing key, confirm it in the device
   or browser prompt.
   When **Create a passkey** appears, select it. Choose where to save the key in the
   device or browser prompt. Check that the key appears in the list.
   If confirmation expires, select **Confirm again** and start a fresh confirmation.
   If the key creation result is unknown, close the dialog and check the key list before retrying.
   If no key appears and the same passkey manager refuses to create another,
   use a different device or passkey manager.
   You may need a different device or passkey manager to add a second key.
2. Select **Sign in with a passkey** on the sign-in page. Some browsers also offer the key when
   you select the email field. After **Sign out** in **Account security**, select
   **Sign in with a passkey** on **Sign in again**. A protected account still requires its
   authenticator code or an unused backup code. In the Operations Console, a sensitive action can request the same proofs
   in the active session.
3. Open the key's actions menu. Use **Rename** to update the label shown in AMCore. Use
   **Revoke** and confirm with your password or another key. Protected accounts must also
   provide a current second factor. After the code is accepted, re-enter your password
   or use **Already saved passkey** if offered, then select **Revoke** again. If you use
   a passkey, your device or browser prompts you again. Use a key other than the one
   you are revoking. The form keeps your choice about ending active sessions.
   Check that the key leaves the list. If the revoke response is lost, close the dialog
   and check the same list before retrying. Revocation disables the key and its synchronized copies.
   The device or manager may still show the saved entry. Select
   **End all active sessions** when a lost device may still hold a session. The current session
   also ends. Sign in again with a remaining method and open **Account security** to
   check the list. Earlier bearer tokens of ordinary independent clients can remain valid until expiry.
4. Keep a second key or a password. When you set your first password from **Account security**,
   use an existing key and confirm the email link in that same browser session. This keeps
   the keys and ends the current sessions. A password is required before a Passkey-only account
   becomes a system administrator. Before moving a passwordless account to a separate RP ID,
   set its first password from a site where its key works. Then open the new site and add a key.

If an ordinary account with no password loses all its keys, choose **Can’t sign in with a passkey?**
on the sign-in or repeat sign-in page. When the policy is off, choose
**Recover access to your account**. An open session can also reach this page from
**Account security**.
Use the link sent to the confirmed email address. If an account is open in this browser,
follow the sign-out prompt before choosing a new key or password. The sign-out applies
to the open browser session. Keep the original session open for a first-password email.
The recovery link can prepare a new sign-in after the previous session expires.
You can use the same browser without clearing its site data. A first password
for a signed-in account still requires the source session.

When the policy is off, set a password. Successful recovery revokes all old keys and ends
active sessions. Previously issued access tokens for never-protected independent clients may
still work until their ordinary expiry.

A protected account uses the separately trusted
[MFA recovery](mfa-browser.md#recover-without-your-app-or-backup-codes) path. That procedure
keeps registered passkeys and requires a local password and recovery ticket before the
operator sets up a new authenticator. Revoke a lost passkey separately after access is restored.

## Confirm a sensitive action in a fork

Keep the command behind its existing authorization guard and freshness window.
For a Console command, use `@RequireFreshAuth()` on the API handler. Pass a shorter
window in seconds when the command requires one, for example `@RequireFreshAuth(120)`.
Use `useStepUpMutation()` and `ConsoleStepUpDialog` in the web feature to repeat the
same command after confirmation. A short-window refusal returns the missing proof types
and the window. The interface asks for the missing proof and retries the same command.
The server checks the exact family, permissions and
required proofs before the command runs. Verify the command response and its audit event.
Also verify that a missing required proof leaves the target unchanged.

See the existing [session revocation hook](../../apps/web/src/features/console-user-sessions/model/use-revoke-session.ts),
[dialog](../../apps/web/src/features/console-user-sessions/ui/SessionRowMenu.tsx),
and [Console API controller](../../apps/api/src/core/admin/admin.controller.ts).
Keep a password-only operation on its explicit password path. The default
freshness guard and MFA contract are documented in [Sessions](sessions.md#step-up-re-authentication).

## Disable or change domains

Run `node dist/cli/passkeys.js off` from the compatible API package. This leaves enrolled keys
stored. The sign-in screen stops offering them. Accounts already using keys can view and revoke
them with the applicable fallback proof. Ordinary accounts without passwords can recover by
setting a password. Use the same command with `on` and your configuration to enable new attempts.
The old short-lived proofs will not become valid again.

Changing an RP ID requires a new key. Keep a working fallback before changing domains. Already
published sessions keep their own rules. Test both rollback and recovery with a disposable copy
before changing a serving deployment. After accounts depend on Passkeys, keep compatible API
and web images for disabling and recovery.

For real devices use a private [managed HTTPS preview](../operations/local-stands.md#review-a-preview-from-a-phone-on-the-same-wi-fi).
The QR for the preview opens the website. A different QR may appear in the system's Passkey
prompt to use a nearby phone. The second feature depends on the device, browser, and provider.
