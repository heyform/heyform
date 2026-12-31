# Public form and submissions

Public form and submissions lets an anonymous respondent open a published form at `/form/:formId`, see required-field validation, submit an answer to reach the Thank You screen, and lets the form owner inspect the persisted answer in Submissions and Analytics, correct an answer while keeping its edit history, and see how many submissions were edited.

## Sub-features

- `public-render` loads a published form at `/form/:formId` for an unauthenticated respondent.
- `public-required-validation` blocks empty submission on a required field and shows `This field is required`.
- `public-submit` submits valid answers and displays the Thank You ending screen, with the ending's embedded website below its text when one is set.
- `owner-submissions-readback` lists the submitted answer in the owner's Submissions inbox (`/submissions`).
- `owner-answer-edit` edits an answer from the submission detail, marks it `Edited`, and keeps the replaced answer in its `Edit history`. Saving an unanswered question unchanged records nothing.
- `owner-analytics-readback` reflects the response in the owner's Analytics report (`/analytics`), including `Edited submissions: <n> of <total>` once one is edited.
- `closed-form-unavailable` shows `Form unavailable` with no inputs or submit button for an unpublished/closed form.

## How to get to it (user POV)

- Respondent: open the published share URL `<webUrl>/form/:formId` in a browser without logging in.
- Owner: open the form in the dashboard and select `Submissions` (`/form/:formId/submissions`) or `Analytics` (`/form/:formId/analytics`), or click the form from `Recent forms` on the workspace overview.

## Driving it with verify-heyform

Preconditions:

- Isolated HeyForm instance is healthy (`doctor` exits `0`).
- A published form from `form-builder`: required `Short text` `Your feedback` (placeholder `Tell us`), optional `Anything else?`, and a `Thank you!` ending with `Embed a website` set to `https://example.com/booking`.

- **Open public form as anonymous respondent.** Create a separate unauthenticated context via `const respCtx = await ctx.createContext()`, open a page, and run `await respPage.goto('/form/' + formId)`. `Your feedback` is visible, its textbox has placeholder `Tell us`, and the button is `Next` (only the last question shows `Submit`).
- **Trigger required validation.** Click `respPage.getByRole('button', { name: 'Next' })` without typing. Text `This field is required` appears and the form does not advance. Capture `public-validation-error`.
- **Fill and submit.** Fill `respPage.getByRole('textbox').first()` with `Fast setup`, capture `public-filled`, click `Next`, then click `Submit` on `Anything else?`. `Thank you!` becomes visible above `iframe.heyform-ending-embed` with `src` `https://example.com/booking` and a `sandbox` without `allow-top-navigation` or `allow-modals`. Capture `public-thank-you`.
- **Owner readback in Submissions.** On the signed-in owner page, navigate to `/workspace/<workspaceId>/project/<projectId>/form/<formId>/submissions`. Confirm the Inbox table contains `Fast setup`. Reload the page and confirm the row persists. Capture `owner-submissions`.
- **Edit an answer.** Click the `Fast setup` cell. In `page.getByRole('dialog').getByRole('group', { name: 'Your feedback' })`, click `getByRole('button', { name: 'Edit: Your feedback' })`, fill the textbox with `Clear setup`, and click `Save`. Click the `Edited` button: `getByRole('list', { name: 'Edit history' })` has one entry showing the editor's name, the time and `Before Fast setup`. Capture `owner-edit-history`.
- **Unchanged save.** In the `Anything else?` group, click `Edit: Anything else?` and `Save` without typing. No `Edited` button appears. Press Escape, reload, and confirm the list shows `Clear setup`.
- **Owner readback in Analytics.** Navigate to `/workspace/<workspaceId>/project/<projectId>/form/<formId>/analytics`. Confirm the report shows `Your feedback`, `Clear setup`, and `Edited submissions: 1 of 1` (reload every 2 s until it appears). Capture `owner-analytics`.

## Gotchas

- Always use a separate `ctx.createContext()` for the respondent; reusing the owner context sends session cookies and does not test anonymous respondent behavior.
- Unpublished forms return `Form unavailable` on `/form/:formId` with no textbox or button — publish the form first unless specifically verifying `closed-form-unavailable`.
- The ending's website never loads under `exec`, which blocks external origins. Prove the frame's `src` and `sandbox`, not its content.
- Analytics report counts are cached briefly by `FORM_REPORT_RATE` (default 5s). If you submit a second response immediately after viewing Analytics, wait or reload after the rate window before asserting the updated count.
