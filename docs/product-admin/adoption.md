# Add product administration to your product

Use the ready pages as your application's administration area, or build your own
interface over the public headless modules. This guide helps a product developer
choose the composition, initialize a clean fork and prepare a local demonstration.
Business modules such as orders, inventory and CRM records belong to your product.

## Choose a recipe

Start with the access decisions below, even if your team supplies its own
agent instructions. Agree on them or say which ones can wait **before**
opening the wizard or recommending a preview. Use the closest example below.
If you do not need a team panel yet, you can defer this choice. Revisit it before
opening access. Skipping setup does not remove existing pages.

1. Can anyone sign up, or do people need an invitation?
2. Can people create their own organizations? [Choose both policies](organization-establishment.md#choose-deployment-policies) separately. Both default to on in the starter.
3. Who can invite people? Staff use the administration panel. Platform operators
   use the Operations Console to monitor the system. Staff do not need the platform role `SUPER_ADMIN` to manage a team.
4. Can staff switch teams? Should signing out of the site also sign them out of the panel?
   If staff must qualify before login, [require a grant on a separate host](placement-and-sessions.md#set-product-access).

The wizard saves product settings. It does not apply these access decisions.
For a new product, continue with [initialization](#initialize-a-clean-product).
For a running product, [check existing access](#check-existing-access) first.

### Public shop with staff administration

Keep buyers separate from staff. For example, customers buy products while three
employees manage the shop. Allow buyers to sign up and turn off self-service
organization creation. Invite staff to one organization. The ready panel
opens a person's only organization automatically. **All organizations** stays
available. People who join a second team can switch between them.
To hide that choice, [connect your own panel](integration.md#fixed-internal-organization-for-a-shop)
to the permanent organization ID on the server.

### CRM or ERP as the working application

People sign in and work directly in the application. For example, salespeople use
CRM records while authorized administrators manage the team. Choose one hidden
company or an explicit organization selector. Show team administration only with
the required capabilities. The ready shell needs no new root mount or `basePath`.

### SaaS with several organizations

Configure public registration and self-service organization creation independently.
For example, a new account creates a company, invites colleagues, then switches
between companies where it holds membership. Preserve invitation consent and
organization selection. Registration alone grants no staff membership.

The ready composition demonstrates the shell, organization selection and management
modules. The custom composition demonstrates a fixed company and a different visual
style.

A hidden selector still uses the backend organization model. Use the
[trusted setup](organization-establishment.md) or
[operator invitation](organization-provisioning.md) to obtain the real immutable ID.
Keep it in server-owned composition. Never select staff membership from buyer input
or from whichever organization happens to appear first.

See [placement and sessions](placement-and-sessions.md) before choosing path or host
login. Path mode shares the website session. Host mode uses an independent staff
session; moving pages alone does not establish that boundary.

## Initialize a clean product

If you came straight here, [choose how people get access](#choose-a-recipe)
before running the wizard. If you already checked the release and made that
choice, continue below without repeating either step.

Use the supported Node version and the `packageManager` version in your checkout.
Start with a clean fork, without maintainer context, credentials or copied dependencies.
For a new product without a verified source, first follow [repository choice and source-tag setup](../operations/updating-a-fork.md#initialize-once-from-the-supported-source-tag).
Before the identity commit below, verify that `initialized_from_amcore_version` matches the original source tag.
This local demonstration alone does not establish supported release/update provenance.
Install its frozen dependencies and prepare the shared/API generated artifacts:

```sh
pnpm install --frozen-lockfile
node scripts/api-e2e-ci.mjs --prepare
pnpm exec husky
```

1. Initialize product identity. Use the wizard, [ask an agent to guide setup in chat](../frontend/brand-theme-and-tokens.md#configure-a-product-with-an-agent), or use the following commands. The values below belong to this example; substitute
   your product's identity for a real fork. Inspect the dry run, then apply it. [Connect custom agent instructions](../amcore.md) separately.

   ```sh
   pnpm init:product --non-interactive --product-name 'Example staff app' --purpose 'Internal staff administration' --description-en 'Example staff application' --upstream-sync-policy 'Manual reviewed updates' --workflow-mode flexible --theme-mode system --package-name example-staff-app --dry-run
   pnpm init:product --non-interactive --product-name 'Example staff app' --purpose 'Internal staff administration' --description-en 'Example staff application' --upstream-sync-policy 'Manual reviewed updates' --workflow-mode flexible --theme-mode system --package-name example-staff-app --yes
   ```

2. Inspect the changes. With these flags, the brand files are the paths below.
   Review any additional reported path before staging it. Commit the identity before
   other changes, so later review diffs stay small.

   ```sh
   git add -- PROJECT_CONTEXT.md package.json apps/web/src/app/manifest.ts apps/web/messages/en.json apps/web/messages/ru.json
   git diff --cached --check
   git diff --cached
   git commit -m 'chore: initialize product identity'
   git status --short
   ```

Served locales and the Operations Console mode are build settings in
`packages/shared/src/config/locales.json` and `admin-console.json` (see
[i18n](../frontend/i18n-and-errors.md#task-choose-the-served-locales) and
[Console configuration](../operations-console/configuration.md#topology)). There is no
additional initializer for them and no product-admin/headless-only initializer or
finalizer.

## Set up and verify team access

To [continue in chat](../frontend/brand-theme-and-tokens.md#configure-a-product-with-an-agent),
say “Help me set up team access.” To do it yourself, follow the steps below.
Either way, start with the saved changes and the starting version. Skip the wizard.
If you came from the [fork guide](../operations/updating-a-fork.md#initialize-once-from-the-supported-source-tag),
finish step 4 and follow the delivery steps before deploying. Starting a local
copy does not give anyone access to your live product.

1. Confirm which installation you are setting up. Ask its administrator to
   [apply the two policies](organization-establishment.md#choose-deployment-policies)
   and [check email delivery](../email/delivery.md#verify-delivery-on-a-deployed-stack).
   Agree on test recipients and the number of messages before sending any.
2. If the team already exists, open it. Otherwise, [choose one way to create it](organization-establishment.md#one-shop-with-an-internal-organization).
   A platform operator can [invite the first administrator](organization-provisioning.md).
   On an eligible empty installation, a trusted administrator can instead assign
   a verified account. Preparing an account sends no email. For a new account
   without a password, open **Forgot password** to request a link.
   Where people can [create their own organization](organization-establishment.md#service-with-self-service-companies), its creator becomes its administrator.
3. Sign in again as the team administrator. Complete any [second factor](../auth/mfa-browser.md)
   your account requires. Open the intended organization and **Invitations**.
   [Invite one approved recipient](invitations.md#invite-someone) with only the roles they need.
4. Check that the recipient receives the email, [accepts the invitation](invitations.md#follow-the-recipient-link)
   and can do their work. A success message alone does not confirm delivery.
   In a test copy, check that a customer cannot see or change the team.
   If a reply was lost, [check the original action](invitations.md#when-the-connection-or-permissions-change) before trying again.

### Continue with an agent

Start with the handoff in chat or your team's record. The agent checks the product,
directory, version, changes and target installation. If the handoff is missing,
it asks what you decided. A saved panel address cannot tell it who may sign up.
You can pause at any step. When you return, the agent checks what actually happened
before continuing. Never paste passwords, keys, sign-in codes or email links into chat.

The agent does the work it has permission to do and checks each result.
It asks separately before deploying, spending money, assigning privileges or
sending mail. Agree on recipients, roles and a message limit, including recovery
and verification. Five employees do not imply permission to send five invitations.
If access is missing, the agent gives the responsible person the exact step
and asks for the result needed to continue.

1. **Check the installation.** Compare both [access policies](organization-establishment.md#choose-deployment-policies)
   with your decision. With permission, prepare the deployment settings and
   check the resolved values for API and worker before applying them.
   For a separate panel hostname, keep that placement and check access there.
   Only for a panel on the site with open signup and team creation off, use the
   [isolated access check](../operations/local-stands.md#practice-team-access).
   For a live product, follow the [deployment procedure](../operations/deployment.md)
   for a new installation or an upgrade. Check matching builds, HTTPS, migrations,
   system roles, database, Redis and every API and worker replica. Compare
   `GET /api/v1/auth/signup-policy` and, after sign-in,
   `GET /api/v1/organizations/creation-policy` with the intended behavior.
2. **Check delivery.** Confirm the sender, Resend, public `FRONTEND_URL`,
   panel address and [safe delivery settings](../email/delivery.md#verify-delivery-on-a-deployed-stack).
   Disable link tracking and keep private links out of logs. If mail is unavailable,
   report which steps still need it. Never resend just to find out what happened.
3. **Find the team.** Check existing organizations and pending operations separately
   from initial setup status. Continue with the confirmed ID, even if the team has
   no initial setup record. For a new team, choose [one creation route](organization-establishment.md#one-shop-with-an-internal-organization).
   With a trusted platform operator and working mail, prefer
   [create and invite](organization-provisioning.md). Keep the original request
   and operation ID for recovery. The operator uses their own second factor.
   A prepared installation alone does not grant operator access. Never activate
   [platform MFA](../auth/mfa-deployment.md) as part of team setup.
4. **If you chose trusted assignment**, the authorized administrator or agent
   runs [the setup commands](organization-establishment.md#installation-without-console).
   Require `eligible-empty`, no prior team or completion and self-service creation off.
   Run `prepare-account`, then let the person complete recovery or use their existing
   sign-in method. Verify identity separately. Check `account-status` for the
   original user ID and `emailVerified: true`. Confirm the person, name and slug
   before `bootstrap`. Match the returned IDs to `completed-intact`.
   [Resolve any other result](organization-establishment.md#state-and-recovery-reference)
   before proceeding. Never switch creation methods after a lost reply.
5. **Try the panel.** Sign in personally in a fresh session. Check the team ID
   and permission to manage invitations. For a [fixed team](integration.md#fixed-internal-organization-for-a-shop),
   verify the server binding, return links, email links and a second membership
   on that installation. A shortcut to the ready panel still allows switching.
6. **Invite one person.** Confirm the address and roles before sending. Check
   processing, receipt and opening separately. The invitation should open the
   panel in the invitation language. Registration verification should open it in
   the language chosen at registration. The recipient signs in and accepts personally.
   Check that new membership appears only after acceptance. Verify both the assigned
   role and an action it cannot perform.

   If the panel confirms processing but the list fails to refresh, choose
   **Review current state**. If the result is unknown, choose **Recover operation**
   to [check the original request](invitations.md#when-the-connection-or-permissions-change)
   without resending. Reissuing invalidates the previous link.

Report what worked, where it worked, who confirmed it and what remains.
A local test cannot confirm live sign-in or delivery to an external mailbox.

## Check existing access

After a move or update, start with a read-only review. Identify the original
version and the commands available on the current installation. Review accounts,
team membership and roles. Check who can invite staff and look for
[pending invitations](invitations.md) in the intended team.

Check the signup and organization creation policies. Find out where staff sign
in and whether signing out of the site also signs them out of the panel.
Compare what people can do with [what you intended](#choose-a-recipe).
Do not rerun initialization or create another team to restore access.
An [existing organization without a setup record](organization-establishment.md#state-and-recovery-reference) can be valid.

Report differences before making changes. Test the proposed access in an isolated
copy, including sign-out and direct links to another team. If staff previously
used platform accounts, verify their new access in a fresh session and retain
a working operator account. Get approval before changing any roles.
Then [verify access](#set-up-and-verify-team-access) on the intended installation.

## Connect the chosen interface

The [ready-page entry](README.md#connect-the-ready-pages) documents the physical
routes and composition imports. The default administration area is `/manage`.
An empty membership list permits creation only when policy allows it. One membership
opens that organization; `?view=list` retains explicit selection. Several memberships
show the selector. Every selected page still checks current membership and authority.

The custom shop, member, role and invitation generators require `"mode": "path"`
in `packages/shared/src/config/product-admin.json`. For host placement, use the
[ready host recipe](placement-and-sessions.md#configure-or-move-the-administration-area).
Do not change a real host deployment to run these examples.

The custom shop demonstration (`node scripts/fixtures/organization-shop-headless.mjs
--preview`) needs a single-language product without the Operations Console: one locale in
`locales.json` and `"mode": "disabled"` in `admin-console.json`. The generator stops with
an error when you pass `--preview` and the build is configured otherwise. For other selected builds, omit
`--preview`. This relaxes only the locale/Console requirements; product-admin
path mode is still required. The generator creates a disposable directory, prepares the custom
code there and prints the directory and commands to run.

The fixed ID in a generated demonstration is not a production setup mechanism.
For a real product, substitute your trusted organization ID in the server mount.
Keep its membership/TeamAccess check and explicit login destination.

The member, role and invitation generators also preserve the source's current
locale and feature choices. They replace current mounts in a separate copy.
Run them without extra flags.

## Your own appearance

Headless modules provide operations and state. Your product owns markup, typography,
colors, layout and control presentation. The ordinary ready pages and the cosmic
shop example use the same public organization-context APIs.

In the generated shop copy:

- `_pages/shop-team/ui/shop-team.tsx` composes the product presentation.
- `shop-directory.tsx` owns search and member tiles; selecting a member opens a full-width dossier.
- `shop-dossier.tsx` owns the identity and Roles/API keys/Membership sections.
- `shop-operations.tsx` preserves operation state across those sections.
- `shop-roles.tsx`, `shop-keys.tsx` and `shop-membership.tsx` consume public headless hooks directly.
- `shop-team.module.css` owns the page's panels, spacing and control geometry.
- `apps/web/src/app/globals.css` owns light/dark semantic color values. Root values
  also reach login and confirmation dialogs rendered outside the page container.

Replace these product-owned presentation choices while retaining the public module
contract. Use the existing [semantic tokens](../frontend/brand-theme-and-tokens.md)
and shared controls. Keep keyboard focus, contrast, translations and confirmation
meaning. Independent markup does not automatically prove accessibility. The ready table/row menus
and the shop directory/dossier demonstrate different journeys over the same public operations.
Back and section changes require an explicit decision before discarding a role draft.
Pending and unknown operations stay mounted and block unsafe navigation.

## Verify and recover

Use the [managed stand commands](../operations/local-stands.md) printed by each
generator for its real-stack check. Preparing or compiling a copy is not runtime proof.
Check an authorized user, a buyer/nonmember, a real foreign organization, changed login,
failed primary/secondary reads, one-time key concealment and irreversible removal.
The invitation-management response proves issuance; the dedicated mail fixture proves
rendered mail and explicit consent. The three-host fixture proves session separation.

Show the current status of retained [member-key records](member-api-keys.md).
Revoking a key disables authentication; it does not imply deleting its inventory row.

Render cached resource data only when its `available` flag is true. Preserve a dirty
draft separately from the current snapshot and revision. A committed write with a failed
refresh remains committed. An unknown outcome requires inspection; refreshing must not
repeat the write. See the [member](organization-members.md), [role](role-definitions.md)
and [invitation](invitations.md) contracts for exact outcomes and recovery.

Key-bearing examples disable traces, screenshots and video in the specs, including
CI retries/failures. Ordinary HTML reports may contain safe statuses and assertions,
never raw credentials, response/DOM attachments or secret-bearing errors. Mail/token-URL
fixtures retain their stricter step-free list reporter without HTML. Keep one-time
secrets in memory, acknowledge/clear them, and close every credential-bearing page safely.

Stop the preview with `pnpm stand down --id <preview-id>`, replacing the placeholder
with the exact ID used to start that preview. Use the ID printed by the generator
when applicable. Add `--purge` only when deliberately deleting that preview's owned data.
