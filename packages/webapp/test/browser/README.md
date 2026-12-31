# UI state matrix

Run from the repository root after installing dependencies and building shared packages. Start the API against a disposable database and Redis. The tests create users, workspaces, forms and submissions. The default API is `http://127.0.0.1:9157`. Set `E2E_BASE_URL` to override it.

```sh
pnpm --filter ./packages/webapp exec playwright install --only-shell chromium
pnpm --filter ./packages/webapp test:browser --grep @p0
UI_REQUIRE_FULL=1 pnpm --filter ./packages/webapp test:browser

pnpm --filter ./packages/webapp exec playwright install firefox webkit
UI_ALL_BROWSERS=1 UI_REQUIRE_FULL=1 UI_EVIDENCE=1 pnpm --filter ./packages/webapp test:browser
node packages/webapp/test/browser/diff-ui-evidence.mjs
```

Playwright builds the webapp in Vite test mode and serves it on `127.0.0.1:3100`. Each test gets a new browser context. The dashboard and embeds share a published survey per worker. The publish → submit → readback test uses a separate form and an anonymous respondent context. The browser blocks external requests and disables Google Fonts. The API keeps email verification enabled in CI. Set `E2E_REDIS_PORT` and `E2E_REDIS_DB` to match your API so the fixtures can read verification codes.

## Reading results

On pushes and PRs targeting `next` or `main`, merge groups and manual runs, `server-e2e.yml` runs Chromium `@p0` in parallel with the server jobs. Download `ui-smoke` within seven days for the scenario table and Playwright report.

**Daily UI verification** runs all scenarios in Chromium, Firefox and WebKit at 02:23 UTC on the default branch. Select **Run workflow** in Actions to run the full suite on demand. The job summary shows coverage and changes.

1. Download and extract `ui-evidence-report` within 30 days. Keep the folders together.
2. Open `diff-report/index.html`. Filter by changes, unsuccessful scenarios or all scenarios. Click an image for full resolution. Expand **ARIA changes** for the text diff.
3. Open `html/index.html` for Playwright steps and failure screenshots. Use `report.md` for the scenario table and `report.json` for timings and test IDs.

The comparison uses the latest available `ui-evidence-baseline` from an earlier successful full run on the same branch. The first run labels every scenario as new. Failed runs retain available evidence and leave the baseline intact. Each passing scenario needs a screenshot and an ARIA snapshot of its primary page when `UI_EVIDENCE=1`.

Resizes and changes above 0.1% of pixels get a visual flag. A timing flag means a scenario took at least twice as long and at least one second longer. Review these flags manually. Only test failures, incomplete coverage and evidence or workflow errors fail the full run.

To compare locally, extract a baseline into `coverage-e2e/ui-prev/` with `report.json` and `evidence/` at its root. Run the last two commands above. Open `coverage-e2e/ui-matrix/diff-report/index.html`. Use the same OS and browser versions to reduce rendering differences.

## Coverage rules

- Each row is one scenario per browser. A passing scenario covers its tagged inventory entries. A route can have several scenarios, so check failures even when all routes have a pass.
- Use `@route:ComponentName` from `src/routes/index.ts` (`WorkspaceGuard` for the root redirect). For each field in `src/consts/form.ts` add an assertion to the wide and narrow loop in `fields.e2e.ts` with `@field:ENUM_NAME`. Tag embed modes with `@embed:mode`.
- `@p0` selects critical flows for a quick local run. `@mock` marks scenarios with simulated GraphQL responses. Keep `mock-form.ts` aligned with the public form query. These scenarios measure UI behavior only.
- Full runs require every selected test to pass without retries or skips and every inventory entry to have a pass in each selected browser. Uncaught errors, unexpected application console errors and HTTP 5xx responses fail the test. The HTTP 400 retry case expects exactly one logged error matching the simulated response.
- The field viewports are 1440 × 900 and 390 × 844. The Chromium rating snapshots mask the numeric labels to isolate icon fill and wrapping. Review any diff before regenerating with `pnpm --filter ./packages/webapp test:browser --grep 'rating fills' --update-snapshots=changed`.

## Limits

A narrow viewport does not exercise a device keyboard or touch hardware. Payment checks the unconfigured state. Upload tests file selection and validation. The signature test checks visible ink before and after Clear. It leaves verification of the persisted signature value open. The embed tests use the local SDK, a same-origin host and a real published form. They do not verify a deployed CDN or third-party cookie policies.
