# Form builder

Form builder lets a workspace member create a new form inside a project, add and configure question fields, toggle validation, switch between builder panels, preview validation, and publish the form for respondents.

## Sub-features

- `form-create-scratch` creates a new blank form from a project's `Create Form` modal and opens `/create`.
- `builder-add-question` adds a question field (such as Short text or Choice matrix) and edits its title and required toggle.
- `builder-preview` opens the interactive Preview dialog and enforces required-field validation.
- `builder-views` switches between `Questions`, `Design`, `Logic`, `Translations`, and `Form settings` without losing the active question.
- `builder-publish` publishes the draft schema and transitions to `/share` with a live public URL.

## How to get to it (user POV)

- Open a project from the workspace sidebar (`/workspace/:workspaceId/project/:projectId`), click `Create Form`, and choose `Start from scratch` (or `Select a template`).
- Open an existing form's `Edit` / builder route at `/workspace/:workspaceId/project/:projectId/form/:formId/create`.

## Driving it with verify-heyform

Preconditions:

- Isolated HeyForm instance is healthy (`doctor` exits `0`).
- Signed-in owner context has an existing workspace and default project (from `auth-and-workspace`).

- **Open project and create form.** Navigate to `/workspace/<workspaceId>/project/<projectId>`, click `page.getByRole('button', { name: 'Create Form' })`, and inside `page.getByRole('dialog')` click `getByRole('button', { name: 'Start from scratch' })`. The browser navigates to `/workspace/<workspaceId>/project/<projectId>/form/<formId>/create`.
- **Add and edit question.** Click `page.getByRole('button', { name: 'Add question' })`, choose a question type (e.g. `page.getByRole('button', { name: 'Short text' })`), fill `page.locator('.heyform-block-title[contenteditable]')` with `Your feedback`, and toggle `page.getByText('Required', { exact: true }).locator('..').getByRole('switch')`. The switch reports checked and the title reads `Your feedback`.
- **Capture builder state.** Run `await ctx.capture(page, 'builder-question')`. The screenshot and ARIA snapshot show `Your feedback` and the enabled `Required` switch.
- **Preview validation.** Click `page.getByRole('button', { name: 'Preview' })`. Inside `page.getByRole('dialog')`, verify heading `Your feedback`, click `getByRole('button', { name: 'Submit' })`, and confirm `This field is required` appears. Close the dialog.
- **Publish form.** Click `page.getByRole('button', { name: 'Publish', exact: true })`. The browser navigates to `/workspace/<workspaceId>/project/<projectId>/form/<formId>/share` and displays `<webUrl>/form/<formId>`.
- **Confirm persistence.** Reload `/create` and confirm `page.locator('.heyform-block-title[contenteditable]')` still reads `Your feedback`. Capture `builder-published-share` on `/share`.

## Gotchas

- `BuilderSync` debounces draft schema saves. Wait for the question title to settle or publish directly via `Publish` rather than immediately closing the tab right after typing.
- Opening `Translations` on a fresh form prompts a `Set your primary language` dialog before showing `Add language`.
- Opening `Agent` without a configured workspace AI provider shows `The agent needs an AI model` rather than a chat composer.
