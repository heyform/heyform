# HeyForm verification map

This directory is the maintained source for verifying the user-facing behavior of HeyForm. Read this index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Local MongoDB (`127.0.0.1:27017`) and Redis (`127.0.0.1:6379`) are reachable (`docker compose -f docker-compose.development.yml up -d mongo redis`).
- Launch an isolated HeyForm stack with `.agents/skills/verify-heyform/scripts/verify-heyform.mjs launch --run-id <run-id>` (add `--build` if server or shared packages changed).
- Run `.agents/skills/verify-heyform/scripts/verify-heyform.mjs doctor --run-id <run-id> --out /tmp/heyform-verify-evidence/<run-id>/doctor.json` and require `"ok": true` with matching `webUrl`, `mongoDb`, `redisDb`, and `gitShaMatches: true`.
- Never drive a developer's existing dev server on `127.0.0.1:3000` or `127.0.0.1:9157`.

## Driving conventions

- Start every journey from the isolated run's `webUrl` using `.agents/skills/verify-heyform/scripts/verify-heyform.mjs exec --run-id <run-id> --script <journey.mjs> --out-subdir <feature>`.
- Prefer ARIA roles and accessible names (`getByRole`, `getByLabel`, `getByPlaceholder`, `getByText`) over CSS selectors or DOM positions.
- Use separate Playwright contexts (`createContext()`) for the form owner and anonymous respondents so cookies never bleed between personas.
- Use `capture(page, '<name>')` at both the action state and the resulting state so screenshots and ARIA snapshots are recorded alongside `actions.json`.
- Always run `cleanup --run-id <run-id>` after the run; never delete `/tmp/heyform-verify-evidence/<run-id>`.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes both `.png` screenshots and `.aria.txt` snapshots plus `actions.json` with zero `browserErrors`.
- Mutation proof includes a second user-facing readback (page reload, owner `/submissions` and `/analytics` views, or a read-only GraphQL query via `ctx.gql`).
- Record the feature ID and entry point used with every artifact.
- Report an unreachable path with the attempted step and unmet precondition. Never report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order:

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with verify-heyform` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact step and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Features

- [Auth and workspace](./auth-and-workspace.md) covers account signup, password login, validation errors, workspace creation, and anonymous route redirects.
- [Form builder](./form-builder.md) covers creating a form in a project, adding and configuring questions, placeholders, an ending's embedded website, switching builder views, preview validation, and publishing.
- [Public form and submissions](./public-form-and-submissions.md) covers anonymous respondent submission, required-field validation, Thank You confirmation with an embedded website, owner readback in Submissions and Analytics, and editing answers with their edit history.
- [Form share and settings](./form-share-and-settings.md) covers public share links, Open Graph title updates, embed code generation, framing headers, and form settings persistence.

Not covered yet: the workspace and builder AI Agent and AI settings, integrations, members and invitations, and project trash. Driving the Agent needs an AI provider; a local OpenAI-compatible fake also needs private outbound requests allowed on the disposable server (`ALLOW_PRIVATE_OUTBOUND`, see `packages/server/src/utils/outbound-url.ts`), which `launch` doesn't set.
