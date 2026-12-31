---
name: verify-heyform
description: "Launch an isolated HeyForm stack (NestJS API + Vite React webapp), drive user journeys in Playwright across the creator dashboard, form builder, public form renderer, and GraphQL/REST API, capture proof artifacts, and tear down cleanly without touching a running dev instance. Use whenever proving UI, builder, respondent, auth, or API changes in HeyForm."
---

# Verify HeyForm

Drive the real HeyForm web application (dashboard, form builder, public respondent renderer) and API (`/graphql`, `/api/v1/*`, `/health/ready`) against a disposable MongoDB database and Redis DB without interfering with a developer's running `127.0.0.1:3000` / `127.0.0.1:9157` dev stack.

Read [`features/README.md`](./features/README.md) before driving a feature.

## Prerequisites

Local MongoDB (`127.0.0.1:27017`) and Redis (`127.0.0.1:6379`) must be reachable:

```sh
docker compose -f docker-compose.development.yml up -d mongo redis
```

Chromium for Playwright must be installed once (already present if `packages/webapp` browser tests have run):

```sh
pnpm --filter ./packages/webapp exec playwright install --only-shell chromium
```

## Launch

Start an isolated HeyForm server + Vite webapp pair on free localhost ports with a fresh MongoDB database (`heyform_verify_<run_id>`) and an unclaimed Redis DB pair (`2/3`..`14/15`, because Bull uses `REDIS_DB + 1` and the default dev server owns DBs `0` and `1`):

```sh
.agents/skills/verify-heyform/scripts/verify-heyform.mjs launch --run-id <run-id>
```

Pass `--build` if you changed `packages/server` or shared packages (`packages/utils`, `packages/shared-types-enums`, `packages/answer-utils`) since the last `pnpm build:server`:

```sh
.agents/skills/verify-heyform/scripts/verify-heyform.mjs launch --run-id <run-id> --build
```

What `launch` does:
- Builds `packages/server` automatically if `packages/server/dist/main.js` is missing (or when `--build` is passed). No DB seeding is needed: `packages/server/scripts/migrate-seed.js` confirms integrations are static from `src/apps`, and MongoDB starts clean from an empty database.
- Overrides `.env.local` with isolated per-run settings: `VERIFY_USER_EMAIL=false`, `ENABLE_GOOGLE_FONTS=false`, `APP_RATE_LIMIT=10000`, per-run random `SESSION_KEY` / `FORM_ENCRYPTION_KEY` / `INTEGRATION_ENCRYPTION_KEY`, `MONGO_URI=mongodb://127.0.0.1:27017/heyform_verify_<run_id>`, and a free even `REDIS_DB` in `2..14` (reserving `REDIS_DB + 1` for Bull).
- Waits until **all three** readiness gates pass:
  1. `GET <apiUrl>/health/ready` returns HTTP 200 with `status: "ok"`, `checks.mongo: "up"`, and `checks.redis: "up"`.
  2. `GET <webUrl>/api/config` (through the Vite proxy) returns HTTP 200 with `homepageURL === <webUrl>` and `verifyUserEmail === false`.
  3. `GET <webUrl>/login` returns HTTP 200.
- Writes scratch state to `/tmp/heyform-verify/<run-id>/state.json` and creates the persistent evidence directory at `/tmp/heyform-verify-evidence/<run-id>` (override with `--evidence-dir <dir>`).
- Prints a JSON object containing `runId`, `webUrl`, `apiUrl`, `mongoDb`, `redisDb`, `serverPid`, `webappPid`, and `evidenceDir`.

Concurrent runs are safe: each run allocates its own ports, MongoDB database, Redis DB pair (`2/3`..`14/15`), scratch directory, and evidence directory. Never drive an existing dev instance on `:3000` / `:9157`.

Always run **Cleanup** after finishing (and after failed iterations) so processes, ports, and disposable databases are never stranded.

## Doctor

Run this read-only check before driving or whenever anything looks wrong:

```sh
.agents/skills/verify-heyform/scripts/verify-heyform.mjs doctor \
  --run-id <run-id> \
  --out /tmp/heyform-verify-evidence/<run-id>/doctor.json
```

`doctor` verifies:
- Both recorded PIDs (`serverPid`, `webappPid`) are alive.
- `apiPort` is owned by `serverPid` and `webPort` is owned by `webappPid`.
- `<apiUrl>/health/ready` reports `status: "ok"` with MongoDB and Redis up.
- `<webUrl>/api/config` routes through the Vite proxy to our server (`homepageURL === webUrl`, `verifyUserEmail === false`).
- `<webUrl>/login` returns HTTP 200.
- Current `git rev-parse --short HEAD` matches `gitShaAtLaunch`.

Exit code `0` means the instance is healthy and ready to drive.

## Drive

### 1. Ad-hoc Playwright journey runner (`exec`)

Write a small `.mjs` script exporting `export async function run(ctx)` and execute it against your launched instance:

```sh
.agents/skills/verify-heyform/scripts/verify-heyform.mjs exec \
  --run-id <run-id> \
  --script /tmp/heyform-verify/<run-id>/journey.mjs \
  --out-subdir <feature-slug>
```

`ctx` provides:
- `webUrl`, `apiUrl`, `evidenceDir`, `runId`, `state`
- `createContext(options?)`: creates a Playwright `BrowserContext` preconfigured with `baseURL: webUrl`, `locale: 'en-US'`, `viewport: { width: 1440, height: 900 }`, external-origin blocking, and automatic failure on any uncaught `weberror`, `console.error`, or HTTP `>= 500` response. Console errors from blocked external origins, `/api/image` 4xx responses, and the `ValidateError` the form renderer logs after showing a required-field error go to `ignoredConsoleErrors` instead.
- `capture(page, name)`: writes `<name>.png` (full-page screenshot) and `<name>.aria.txt` (Playwright `body` ARIA snapshot) to `evidenceDir`, and logs the step in `actions.json`.
- `record(step, detail)`: appends a timestamped action/result record to `actions.json`.
- `gql(query, variables, cookies)`: posts a GraphQL query against `<webUrl>/graphql` for read-only side-effect checks.

Prefer ARIA roles and accessible names over CSS selectors or DOM positions. Stable handles observed in this codebase:
- Auth (`/sign-up`, `/login`): `getByRole('textbox', { name: 'Name' })`, `getByRole('textbox', { name: 'Email address' })`, `locator('input[type="password"]')`, `getByRole('button', { name: 'Create an account' })`, `getByRole('button', { name: 'Login', exact: true })`.
- Workspace (`/workspace/create`, `/workspace/:id`): `getByRole('textbox', { name: 'Workspace name' })`, `getByRole('button', { name: 'Continue' })`, `getByRole('heading', { name: 'Overview' })`.
- Project & form creation (`/workspace/:id/project/:projectId`): `getByRole('button', { name: 'Create Form' })`, `getByRole('dialog').getByRole('button', { name: 'Start from scratch' })`.
- Builder (`/workspace/:id/project/:projectId/form/:formId/create`): `getByRole('button', { name: 'Add question' })`, `locator('.heyform-block-title[contenteditable]')`, `getByRole('textbox', { name: 'Placeholder' })`, `getByRole('switch', { name: 'Embed a website' })`, `getByRole('button', { name: 'Preview' })`, `getByRole('button', { name: 'Publish', exact: true })`.
- Share, settings, public form: `getByRole('button', { name: 'Standard' })`, `getByRole('button', { name: 'Get the code' })`, `getByRole('textbox', { name: 'Title' })`, `getByRole('link', { name: 'Form settings' })`, `/form/:formId`, `getByRole('button', { name: 'Next' })`, `getByRole('button', { name: 'Submit' })`.
- Submissions and analytics (`/submissions`, `/analytics`): `getByRole('group', { name: '<question title>' })`, `getByRole('button', { name: 'Edit: <question title>' })`, `getByRole('button', { name: 'Edited' })`, `getByRole('list', { name: 'Edit history' })`, `getByText(/Edited submissions: \d+ of \d+/)`.

### 2. Repo Playwright matrix and server E2E suites

You can also run HeyForm's built-in Playwright matrix against the isolated server using `apiUrl` from `launch`:

```sh
E2E_BASE_URL=<apiUrl> pnpm --filter ./packages/webapp test:browser --grep @p0
```

Note: `packages/webapp/playwright.config.ts` builds Vite into `coverage-e2e/ui-dist` and serves it on fixed port `127.0.0.1:3100` (so only one `test:browser` run can hold port `3100` at a time).

For server-only API/GraphQL/REST/MCP verification against an isolated Docker stack (including PostgreSQL or MySQL dialects):

```sh
DATABASE_DIALECT=postgres pnpm --filter ./packages/server test:e2e:docker
```

## Evidence

Proof artifacts are written to `/tmp/heyform-verify-evidence/<run-id>/` (or `--evidence-dir`). That directory survives `cleanup`.

Required proof standards:
- **Real user path:** exercise the actual browser UI (or public API for API features), not internal store setters or test-only mutations.
- **Action and result:** capture screenshots and ARIA snapshots both during/before the key action and after the resulting state (not only a final screen).
- **Side effects:** verify persistence from a second user-facing view (reload the page, inspect `/submissions` and `/analytics` as the owner after an anonymous respondent submits, or confirm via a read-only GraphQL query).
- **No silent errors:** `exec` fails automatically on uncaught browser errors, console errors, or HTTP 5xx responses.
- **Mocks:** only mock external production boundaries (for example, SMTP/Stripe/external OAuth). Never mock HeyForm's own GraphQL resolvers when proving real end-to-end persistence.
- **Test-mode transparency:** `launch` sets `VERIFY_USER_EMAIL=false` and `ENABLE_GOOGLE_FONTS=false`, and `exec` blocks non-localhost origins. Note this in proof reports if a change touches email verification or external font/CDN loading.

## Cleanup

Tear down every instance you started:

```sh
.agents/skills/verify-heyform/scripts/verify-heyform.mjs cleanup --run-id <run-id>
```

What `cleanup` does:
- Stops **only** the recorded `webappPid` and `serverPid` process groups (`SIGTERM`, then `SIGKILL` after 5s). Never kills by process name (`pkill`/`killall`).
- Drops **only** the run's `heyform_verify_*` MongoDB database.
- Flushes **only** the run's Redis DB pair (`redisDb` and `redisDb + 1` in `2..15`; hard-refuses DB `0` and `1`).
- Removes `/tmp/heyform-verify/<run-id>/` scratch state and logs.
- Preserves `/tmp/heyform-verify-evidence/<run-id>/` intact and reports how many evidence entries remain.

## Helpers

- [`.agents/skills/verify-heyform/scripts/verify-heyform.mjs`](./scripts/verify-heyform.mjs) — executable Node ESM helper implementing `launch`, `doctor`, `exec`, and `cleanup`. Uses the repo's installed `@playwright/test`, `mongoose`, and `ioredis` packages with zero extra dependencies.
