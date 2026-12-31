# Public form and submissions

Public form and submissions lets an anonymous respondent open a published form at `/form/:formId`, see required-field validation, submit an answer to reach the Thank You screen, and lets the form owner inspect the persisted answer in Submissions and Analytics.

## Sub-features

- `public-render` loads a published form at `/form/:formId` for an unauthenticated respondent.
- `public-required-validation` blocks empty submission on a required field and shows `This field is required`.
- `public-submit` submits valid answers and displays the Thank You ending screen.
- `owner-submissions-readback` lists the submitted answer in the owner's Submissions inbox (`/submissions`).
- `owner-analytics-readback` reflects the response in the owner's Analytics report (`/analytics`).
- `closed-form-unavailable` shows `Form unavailable` with no inputs or submit button for an unpublished/closed form.

## How to get to it (user POV)

- Respondent: open the published share URL `<webUrl>/form/:formId` in a browser without logging in.
- Owner: open the form in the dashboard and select `Submissions` (`/form/:formId/submissions`) or `Analytics` (`/form/:formId/analytics`), or click the form from `Recent forms` on the workspace overview.

## Driving it with verify-heyform

Preconditions:

- Isolated HeyForm instance is healthy (`doctor` exits `0`).
- A published form exists with at least one required `Short text` question (`Your feedback`) and a `Thank you` ending (from `form-builder`).

- **Open public form as anonymous respondent.** Create a separate unauthenticated context via `const respCtx = await ctx.createContext()`, open a page, and run `await respPage.goto('/form/' + formId)`. Heading `Your feedback` and button `Submit` are visible.
- **Trigger required validation.** Click `respPage.getByRole('button', { name: 'Submit' })` without typing. Text `This field is required` appears and the form does not advance. Capture `public-validation-error`.
- **Fill and submit.** Fill `respPage.getByRole('textbox')` with `Fast setup and clear UI`, capture `public-filled`, and click `respPage.getByRole('button', { name: 'Submit' })`. The Thank You heading (e.g. `Thank you!`) becomes visible. Capture `public-thank-you`.
- **Owner readback in Submissions.** On the signed-in owner page, navigate to `/workspace/<workspaceId>/project/<projectId>/form/<formId>/submissions`. Confirm the Inbox table contains `Fast setup and clear UI`. Reload the page and confirm the row persists. Capture `owner-submissions`.
- **Owner readback in Analytics.** Navigate to `/workspace/<workspaceId>/project/<projectId>/form/<formId>/analytics`. Confirm the report shows the question (`Your feedback`) and non-zero submission/completion count. Capture `owner-analytics`.

## Gotchas

- Always use a separate `ctx.createContext()` for the respondent; reusing the owner context sends session cookies and does not test anonymous respondent behavior.
- Unpublished forms return `Form unavailable` on `/form/:formId` — publish the form first unless specifically verifying `closed-form-unavailable`.
- Analytics report counts are cached briefly by `FORM_REPORT_RATE` (default 5s). If you submit a second response immediately after viewing Analytics, wait or reload after the rate window before asserting the updated count.
