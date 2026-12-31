# Form share and settings

Form share and settings lets a form owner copy the public link, edit Open Graph link metadata, generate embed snippets, and persist form settings such as custom submit button text. HeyForm's own pages refuse to be framed, while published forms can be embedded anywhere.

## Sub-features

- `share-link-display` shows the published public URL `<webUrl>/form/:formId` on `/share`.
- `share-og-title` updates the `#meta-title` Open Graph title and reflects it in the public page `<title>` and `og:title` tag.
- `share-embed-code` opens the `Standard` embed code modal containing `data-heyform-type="standard"` and the form's custom URL.
- `settings-submit-text` enables and persists custom submit button text on `/settings`, shown on the public form's last question.
- `share-framing` sends `X-Frame-Options: DENY` and `frame-ancestors 'none'` for HeyForm's pages such as `/login`, and neither for a published form at `/form/:formId`.

## How to get to it (user POV)

- From any form in the dashboard, choose `Share` in the form navigation bar (`/workspace/:workspaceId/project/:projectId/form/:formId/share`).
- Choose `Form settings` in the form navigation bar (`/workspace/:workspaceId/project/:projectId/form/:formId/settings`).

## Driving it with verify-heyform

Preconditions:

- Isolated HeyForm instance is healthy (`doctor` exits `0`).
- Signed-in owner context owns a published form at `<formPath>`.

- **Verify share link and embed code.** Navigate to `<formPath>/share`. Confirm `<webUrl>/form/<formId>` is visible. Click `page.getByRole('button', { name: 'Standard' })`, then `page.getByRole('button', { name: 'Get the code' })`. Inside `page.getByRole('dialog').locator('code')`, verify `data-heyform-type="standard"` and `data-heyform-custom-url="<webUrl>/form/<formId>"`. Capture `share-embed-dialog`, then reload `<formPath>/share` to leave the dialog (see Gotchas).
- **Edit Open Graph title.** Wait for `page.getByRole('textbox', { name: 'Title' })` (`#meta-title`) to populate with the saved link title or, without one, the form name, then fill it with `Public QA Survey`. Poll `GET <apiUrl>/form/<formId>` every 500 ms until its HTML contains `property="og:title" content="Public QA Survey"` (the change saves after 300 ms), then open `/form/<formId>` in an anonymous respondent context and confirm `await respondent.title()` equals `Public QA Survey`. Capture `share-og-applied`.
- **Framing headers.** `fetch('<apiUrl>/login')` returns `x-frame-options: DENY` and a CSP with `frame-ancestors 'none'`; `fetch('<apiUrl>/form/<formId>')` returns neither.
- **Update form settings.** Click `page.getByRole('link', { name: 'Form settings' })` or navigate to `<formPath>/settings`. Verify `page.getByRole('button', { name: 'Save changes' })` starts disabled. Click `page.getByRole('switch', { name: 'Submit button text' })`, fill `page.getByRole('textbox', { name: 'Submit button text' })` with `Send feedback`, and click `Save changes`.
- **Confirm persistence.** Reload `<formPath>/settings` and verify the `Submit button text` textbox still has value `Send feedback`; open `/form/<formId>` as an anonymous respondent, answer up to the last question, and verify its button reads `Send feedback`. Capture `settings-persisted`.

## Gotchas

- Opening the Embed dialog currently logs the React error `Functions are not valid as a React child` (the embed type icons are components, but `Select` renders them as nodes), so `exec` reports `ok: false` with two `browserErrors`. That's a product bug, not drift; until it's fixed, check the embed code and treat those two errors as known. After that error the dialog doesn't close with Escape or `Close`, so reload the page.
- Wait for `#meta-title` to load its initial value before calling `.fill()`, or the form load response will overwrite or concatenate with the typed value.
- Server-rendered Open Graph meta tags (`property="og:title"`) are served by `<apiUrl>/form/<formId>` (NestJS `FormController`), while client-side `document.title` updates in the Vite webapp at `<webUrl>/form/<formId>`. Check both when proving metadata changes.
- `Save changes` on `/settings` remains disabled until a field actually changes from its persisted value.
