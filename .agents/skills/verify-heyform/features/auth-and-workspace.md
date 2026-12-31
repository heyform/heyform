# Auth and workspace

Auth and workspace lets a new user register with email and password, sign in, create their first workspace with a default project, and reach the workspace overview while keeping unauthenticated visitors redirected to login.

## Sub-features

- `auth-guard-redirect` redirects an unauthenticated visitor on `/` or `/workspace/...` to `/login`.
- `auth-login-validation` reports required email and password errors when submitting an empty login form.
- `auth-signup` creates a new account from `/sign-up` and signs the user in.
- `workspace-create` creates a named workspace with a default project named `<Name>'s project` from `/workspace/create` and opens `/workspace/:workspaceId`.
- `auth-login-existing` signs an existing user back in from `/login` in a fresh browser context.

## How to get to it (user POV)

- Visit `/` while signed out (redirects to `/login`).
- Visit `/login` directly and click the `create an account` link or fill email and password.
- Visit `/sign-up` directly to create an account.
- After signup with no workspaces, land on `/workspace/create` (or visit `/workspace/create` directly while signed in).

## Driving it with verify-heyform

Preconditions:

- Isolated HeyForm instance is running and `verify-heyform.mjs doctor --run-id <run-id>` exits `0` (`verifyUserEmail: false`).
- Disposable MongoDB database starts empty with no pre-existing user for the test email.

- **Guard redirect.** Open a fresh context via `ctx.createContext()` and navigate with `await page.goto('/')`. The browser redirects to `/login` and shows the `Email address` textbox.
- **Empty login validation.** Click `page.getByRole('button', { name: 'Login', exact: true })`. Validation errors matching `/email address is not allow to be empty/` and `/password is not allow to be empty/` appear.
- **Register account.** Navigate to `/sign-up` (or click `create an account`), fill `page.getByRole('textbox', { name: 'Name' })`, `page.getByRole('textbox', { name: 'Email address' })`, and `page.locator('input[type="password"]')` with a password containing lowercase, uppercase, and a digit (8+ chars, e.g. `VerifyPass123!`), capture `signup-filled`, then click `page.getByRole('button', { name: 'Create an account' })`. The browser navigates to `/workspace/create` and shows heading `Create a new workspace`.
- **Create workspace.** Fill `page.getByRole('textbox', { name: 'Workspace name' })` with `Studio QA`, capture `workspace-create`, and click `page.getByRole('button', { name: 'Continue' })`. The browser navigates to `/workspace/<workspaceId>` (no trailing slash) with heading `Overview`, a workspace switcher button whose name matches `/Studio QA/` (it starts with the initials, `SQStudio QA`), and the link `Ada's project`.
- **Re-login persistence.** Open a second clean context via `ctx.createContext()`, navigate to `/login`, fill the same email and password, and click `page.getByRole('button', { name: 'Login', exact: true })`. The browser lands on `/workspace/<workspaceId>/` (with a trailing slash) and shows the `/Studio QA/` switcher button.
- **Proof.** Run `await ctx.capture(page, 'workspace-overview')` on the second context. `actions.json`, `signup-filled.png`, `workspace-overview.png`, and their `.aria.txt` snapshots exist with zero `browserErrors`.

## Gotchas

- Password signup enforces uppercase + lowercase + digit + at least 8 characters (`^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)...`). Simple passwords fail client-side validation.
- After signup, HeyForm redirects to `/workspace/create?` (with a trailing empty query string). Match with a regex like `/\/workspace\/create/` instead of a strict glob `**/workspace/create`.
- The isolated launcher sets `VERIFY_USER_EMAIL=false` so signup skips `/verify-email`. Changes to the email-verification flow itself must explicitly test with `VERIFY_USER_EMAIL=true` or the `@route:VerifyEmail` Playwright scenario.
- Wait for the workspace URL with a predicate that excludes `/workspace/create`: a pattern like `/\/workspace\/[^/]+\/?$/` also matches `/workspace/create?` and returns before the workspace exists.
- The password input uses a custom `Input.Password` wrapper; target `page.locator('input[type="password"]')` if `getByLabel('Password')` does not match the label wrapper cleanly.
