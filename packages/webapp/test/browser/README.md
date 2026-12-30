# UI state matrix

Run from the repository root after installing dependencies and building shared packages. Start the API against a disposable database and Redis. The tests create users, workspaces, forms and submissions. The default API is `http://127.0.0.1:9157`. Set `E2E_BASE_URL` to override it.

```sh
pnpm --filter ./packages/webapp exec playwright install --only-shell chromium
pnpm --filter ./packages/webapp test:browser --grep @p0
UI_REQUIRE_FULL=1 pnpm --filter ./packages/webapp test:browser

pnpm --filter ./packages/webapp exec playwright install firefox webkit
UI_ALL_BROWSERS=1 UI_REQUIRE_FULL=1 pnpm --filter ./packages/webapp test:browser
```

Playwright builds the webapp in Vite test mode and serves it on `127.0.0.1:3100`. Each test gets a new browser context. The dashboard and embeds share a published survey per worker. The publish → submit → readback test uses a separate form and an anonymous respondent context. External browser requests are blocked. Runtime configuration disables email verification and Google Fonts.

## Reading results

The MongoDB job in `server-e2e.yml` runs the full Chromium suite on PRs, pushes, merge groups and manual runs. The scheduled run adds Firefox and WebKit. The job summary and the `ui-matrix` artifact contain the results. Open `coverage-e2e/ui-matrix/report.md` for the scenario table, `report.json` for per-test results and timings, or `html/index.html` for Playwright steps and failure screenshots.

- Each row is one scenario per browser. A passing scenario covers its tagged inventory entries. A route can have several scenarios, so check failures even when all routes have a pass.
- Use `@route:ComponentName` from `src/routes/index.ts` (`WorkspaceGuard` for the root redirect). For each field in `src/consts/form.ts` add an assertion to the wide and narrow loop in `fields.e2e.ts` with `@field:ENUM_NAME`. Tag embed modes with `@embed:mode`.
- `@p0` selects critical flows for a quick local run. `@mock` marks scenarios with simulated GraphQL responses. Keep `mock-form.ts` aligned with the public form query. These scenarios measure UI behavior only.
- Full runs require every selected test to pass without retries or skips and every inventory entry to have a pass in each selected browser. Uncaught errors, unexpected application console errors and HTTP 5xx responses fail the test. The HTTP 400 retry case expects exactly one logged error matching the simulated response.
- The field viewports are 1440 × 900 and 390 × 844. The Chromium rating snapshots mask the numeric labels to isolate icon fill and wrapping. Review any diff before regenerating with `pnpm --filter ./packages/webapp test:browser --grep 'rating fills' --update-snapshots=changed`.

## Limits

A narrow viewport does not exercise a device keyboard or touch hardware. Payment checks the unconfigured state. Upload tests file selection and validation. The signature test checks visible ink before and after Clear. It leaves verification of the persisted signature value open. The embed tests use the local SDK, a same-origin host and a real published form. They do not verify a deployed CDN or third-party cookie policies.
