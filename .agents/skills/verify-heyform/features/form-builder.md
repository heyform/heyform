# Form builder

Form builder lets a workspace member create a new form inside a project, add and configure question fields, toggle validation, set a placeholder, show a website on an ending, switch between builder panels, preview validation, and publish the form for respondents.

## Sub-features

- `form-create-scratch` creates a form from a project's `Create Form` modal that starts with one untitled `Short text` question and a `Thank you!` ending, and opens `/create`.
- `builder-add-question` adds a question field (such as Short text or Choice matrix), selects it, and edits its title and required toggle.
- `builder-placeholder` sets a question's placeholder, which the preview and the public form show.
- `builder-ending-embed` turns on `Embed a website` for an ending, takes a URL, and shows `Load preview` instead of loading the site until clicked.
- `builder-preview` opens the interactive Preview dialog at the selected question and enforces required-field validation.
- `builder-views` switches between `Questions`, `Design`, `Logic`, `Translations`, and `Form settings` without losing the active question.
- `builder-publish` publishes the draft schema, advances the form `version` by one, and transitions to `/share` with a live public URL.

## How to get to it (user POV)

- Open a project from the workspace sidebar (`/workspace/:workspaceId/project/:projectId`), click `Create Form`, and choose `Start from scratch` (or `Select a template`).
- Open an existing form's `Edit` / builder route at `/workspace/:workspaceId/project/:projectId/form/:formId/create`.

## Driving it with verify-heyform

Preconditions:

- Isolated HeyForm instance is healthy (`doctor` exits `0`).
- Signed-in owner context has an existing workspace and default project (from `auth-and-workspace`).

- **Open project and create form.** Navigate to `/workspace/<workspaceId>/project/<projectId>`, click `page.getByRole('button', { name: 'Create Form' }).first()` (an empty project shows two), and inside `page.getByRole('dialog')` click `getByRole('button', { name: 'Start from scratch' })`. The browser navigates to `/workspace/<workspaceId>/project/<projectId>/form/<formId>/create`.
- **Edit the first question.** Fill `page.locator('.heyform-block-title[contenteditable]').first()` with `Your feedback`, fill `page.getByRole('textbox', { name: 'Placeholder' })` with `Tell us`, and toggle `page.getByText('Required', { exact: true }).locator('..').getByRole('switch')`. The switch reports `aria-checked="true"`.
- **Add a question.** Click `page.getByRole('button', { name: 'Add question' })`, choose `page.getByRole('button', { name: 'Short text' }).first()`, and fill the title with `Anything else?`. The new question is selected, and stays selected after visiting each view and returning through `Questions`.
- **Capture builder state.** Run `await ctx.capture(page, 'builder-question')`. The screenshot and ARIA snapshot show `Your feedback` and the enabled `Required` switch.
- **Preview validation.** Click `page.getByRole('button', { name: 'Preview' })`. The dialog opens at the selected question (`Anything else?`, whose button is `Submit`). Click `Submit` without answering: the preview validates the whole form, jumps to `Your feedback`, and shows `This field is required`. Press Escape to close.
- **Ending website.** Select `page.getByText('Thank you!', { exact: true }).first()`, click `page.getByRole('switch', { name: 'Embed a website' })`, and fill `page.getByPlaceholder('https://example.com')` with `https://example.com/booking`. The canvas shows `page.getByRole('button', { name: 'Load preview' })`; don't click it, as `exec` blocks external origins.
- **Publish form.** Read `formDetail(input: { formId }) { version }` with `ctx.gql` and the owner's cookies until two reads 500 ms apart agree (draft saves also advance it), then click `page.getByRole('button', { name: 'Publish', exact: true })`. The browser navigates to `/workspace/<workspaceId>/project/<projectId>/form/<formId>/share`, displays `<webUrl>/form/<formId>`, and `version` is one higher.
- **Confirm persistence.** Capture `builder-published-share` on `/share`. Reload `/create`: the first question is selected, its title reads `Your feedback`, and `Placeholder` holds `Tell us`.

## Gotchas

- `BuilderSync` debounces draft schema saves. Wait for the question title to settle or publish directly via `Publish` rather than immediately closing the tab right after typing.
- Opening `Translations` on a fresh form prompts a `Set your primary language` dialog that Escape doesn't close. Select `English (US)` in the `Language` combobox and click `Save`.
- Submitting an incomplete form in Preview or on the public form makes the renderer log the `ValidateError` it already shows next to the field. `exec` lists it under `ignoredConsoleErrors` instead of failing the run.
- Opening `Agent` without a configured workspace AI provider shows `The agent needs an AI model` rather than a chat composer.
