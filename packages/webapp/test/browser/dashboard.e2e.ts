import { expect, test } from './fixtures'

test(
  'legacy OAuth denies access and drops the request parameters',
  { tag: ['@route:OAuth'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(
      '/oauth/authorize?client_id=qa&redirect_uri=https%3A%2F%2Fexample.invalid&state=qa'
    )
    await expect(
      page.getByRole('heading', { name: "Access to your HeyForm account wasn't granted." })
    ).toBeVisible()
    await page.getByRole('button', { name: 'Dashboard' }).click()
    await expect(page).toHaveURL(`${survey.workspacePath}/`)
  }
)

test(
  'home opens the owner’s workspace',
  { tag: ['@route:WorkspaceGuard', '@p0'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto('/')
    await expect(page).toHaveURL(`${survey.workspacePath}/`)
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
    await page.getByRole('button', { name: 'Studio' }).click()
    await expect(page.getByRole('menuitem', { name: 'Studio' })).toBeVisible()
  }
)

test(
  'workspace creation requires a name',
  { tag: ['@route:CreateWorkspace'] },
  async ({ ownerPage: page }) => {
    await page.goto('/workspace/create')
    await expect(page.getByRole('heading', { name: 'Create a new workspace' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByText(/workspace name.*empty/)).toBeVisible()
  }
)

test(
  'recent forms open the corresponding analytics report',
  { tag: ['@route:WorkspaceDashboard'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(survey.workspacePath)
    await expect(page.getByRole('heading', { name: 'Recent forms' })).toBeVisible()
    await page.getByRole('main').getByRole('link', { name: 'Feedback' }).click()
    await expect(page).toHaveURL(`${survey.formPath}/analytics`)
    await expect(page.getByRole('heading', { name: 'Report' })).toBeVisible()
  }
)

test(
  'joining as a guest preserves the invitation through login',
  { tag: ['@route:WorkspaceInvitation'] },
  async ({ page, survey }) => {
    const invitation = `${survey.workspacePath}/invitation/${survey.inviteCode}`
    await page.goto(invitation)
    await expect(page.getByRole('heading', { name: /invited to join .*Studio/ })).toBeVisible()
    await page.getByRole('button', { name: 'Join' }).click()
    await expect(page).toHaveURL(url => url.pathname === '/login')
    await expect(page.getByRole('link', { name: 'create an account' })).toBeVisible()
    const cookies = await page.context().cookies()
    expect(cookies.find(cookie => cookie.name === 'HEYFORM_REDIRECT')?.value).toBe(invitation)
  }
)

test(
  'the workspace owner can add a second invitee',
  { tag: ['@route:WorkspaceMembers'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(`${survey.workspacePath}/members`)
    const owner = page.getByRole('row').filter({ hasText: survey.email })
    await expect(owner.getByRole('cell', { name: 'Owner', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Invite member' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Add more' }).click()
    await expect(dialog.getByPlaceholder('name@example.com')).toHaveCount(2)
  }
)

test(
  'workspace settings open on General and tab to the empty connected accounts',
  {
    tag: [
      '@route:SettingsRoute',
      '@route:WorkspaceGeneralSettings',
      '@route:WorkspaceConnectedAccountsSettings'
    ]
  },
  async ({ ownerPage: page, survey }) => {
    await page.goto(`${survey.workspacePath}/settings`)
    await expect(page).toHaveURL(`${survey.workspacePath}/settings/general`)
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Studio')
    await page.getByRole('link', { name: 'Connected accounts' }).click()
    await expect(page).toHaveURL(`${survey.workspacePath}/settings/connected-accounts`)
    await expect(page.getByText('No accounts are connected yet.')).toBeVisible()
  }
)

test(
  'AI Agent settings open on Providers and link to Default models',
  {
    tag: ['@route:AIAgentRoute', '@route:AIAgentProvidersRoute', '@route:AIAgentDefaultModelsRoute']
  },
  async ({ ownerPage: page, survey }) => {
    await page.goto(`${survey.workspacePath}/settings/ai-agent`)
    await expect(page).toHaveURL(`${survey.workspacePath}/settings/ai-agent/providers`)
    await expect(page.getByRole('heading', { name: 'Providers', exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Default models' }).click()
    await expect(page).toHaveURL(`${survey.workspacePath}/settings/ai-agent/default-models`)
    await expect(page.getByRole('heading', { name: 'Default models', exact: true })).toBeVisible()
  }
)

test(
  'the agent opens Add provider for an owner without a provider',
  { tag: ['@route:AgentRoute'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(survey.workspacePath)
    await page.getByRole('link', { name: 'Agent', exact: true }).click()
    await expect(page).toHaveURL(/\/agent\/?$/)
    await expect(page.getByRole('heading', { name: 'The agent needs an AI model' })).toBeVisible()
    await page.getByRole('button', { name: 'Add provider' }).click()
    await expect(page).toHaveURL(`${survey.workspacePath}/settings/ai-agent/providers`)
    await expect(
      page.getByRole('dialog').getByRole('heading', { name: 'Add provider' })
    ).toBeVisible()
  }
)

test(
  'the project lists the active form and offers creation options',
  { tag: ['@route:ProjectForms', '@p0'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(survey.projectPath)
    await expect(page.getByRole('heading', { name: 'Research' })).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Feedback' })).toContainText(
      'Active'
    )
    await page.getByRole('button', { name: 'Create Form' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: 'Start from scratch' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Select a template' })).toBeVisible()
  }
)

test(
  'empty trash links back to the project forms',
  { tag: ['@route:ProjectTrash'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(`${survey.projectPath}/trash`)
    await expect(
      page.getByRole('heading', { name: 'There are no forms in the trash' })
    ).toBeVisible()
    await page.getByRole('link', { name: 'Forms', exact: true }).click()
    await expect(page).toHaveURL(`${survey.projectPath}/`)
    await expect(page.getByRole('main').getByRole('link', { name: 'Feedback' })).toBeVisible()
  }
)

test(
  'the project members deep link opens the member dialog over the project',
  { tag: ['@route:ProjectMembers'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(`${survey.projectPath}/members`)
    await expect(page).toHaveURL(`${survey.projectPath}/`)
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Members in this project' })).toBeVisible()
    await expect(dialog.getByText(survey.email)).toBeVisible()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('heading', { name: 'Research' })).toBeVisible()
  }
)

test(
  'analytics loads the feedback report and switches the date range',
  { tag: ['@route:FormAnalytics'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(`${survey.formPath}/analytics`)
    await expect(page.getByText('1. Your feedback')).toBeVisible()
    const range = page.getByRole('combobox')
    await expect(range).toHaveText('Last week')
    await range.click()
    await page.getByRole('option', { name: 'Last month' }).click()
    await expect(range).toHaveText('Last month')
    await expect(range).toBeEnabled()
  }
)

test(
  'submissions can switch from the inbox to an empty archive',
  { tag: ['@route:FormSubmissions'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(`${survey.formPath}/submissions`)
    const folder = page.getByRole('combobox')
    await expect(folder).toHaveText('Inbox')
    await folder.click()
    await page.getByRole('option', { name: 'Archive' }).click()
    await expect(folder).toHaveText('Archive')
    await expect(page.getByRole('heading', { name: 'No submissions yet' })).toBeVisible()
  }
)

test(
  'the Webhook integration prompts for an endpoint',
  { tag: ['@route:FormIntegrations'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(`${survey.formPath}/integrations`)
    const webhook = page
      .getByRole('listitem')
      .filter({ has: page.getByText('Webhook', { exact: true }) })
    await webhook.getByRole('button', { name: 'Connect' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Connect with Webhook' })).toBeVisible()
    await expect(dialog.getByRole('textbox', { name: 'Endpoint URL' })).toBeEditable()
  }
)

test(
  'standard embed code uses the published share link',
  { tag: ['@route:FormShare', '@p0'] },
  async ({ ownerPage: page, survey, baseURL }) => {
    await page.goto(`${survey.formPath}/share`)
    const link = `${baseURL}/form/${survey.formId}`
    await expect(page.getByText(link, { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Standard' }).click()
    await page.getByRole('button', { name: 'Get the code' }).click()
    const code = page.getByRole('dialog').locator('code')
    await expect(code).toContainText('data-heyform-type="standard"')
    await expect(code).toContainText(`data-heyform-custom-url="${link}"`)
  }
)

test(
  'custom submit text enables saving the pending form settings',
  { tag: ['@route:FormSettings'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(`${survey.formPath}/settings`)
    await expect(page.getByRole('heading', { name: 'Feedback' })).toBeVisible()
    const save = page.getByRole('button', { name: 'Save changes' })
    await expect(save).toBeDisabled()
    await page.getByRole('switch', { name: 'Submit button text' }).click()
    await page.getByRole('textbox', { name: 'Submit button text' }).fill('Send feedback')
    await expect(save).toBeEnabled()
  }
)

test(
  'builder preview validates the required feedback question',
  { tag: ['@route:FormBuilder', '@p0'] },
  async ({ ownerPage: page, survey }) => {
    await page.goto(`${survey.formPath}/create`)
    await expect(page.locator('.heyform-block-title[contenteditable]')).toHaveText('Your feedback')
    await page.getByRole('button', { name: 'Preview' }).click()
    const preview = page.getByRole('dialog')
    await expect(preview.getByRole('heading', { name: 'Your feedback' })).toBeVisible()
    await preview.getByRole('button', { name: 'Submit' }).click()
    await expect(preview.getByText('This field is required')).toBeVisible()
  }
)

for (const view of ['Design', 'Logic', 'Translations', 'Agent', 'Form settings']) {
  test(
    'builder opens ' + view + ' and returns to the same question',
    { tag: '@route:FormBuilder' },
    async ({ ownerPage: page, survey }) => {
      await page.goto(survey.formPath + '/create')
      const title = page.locator('.heyform-block-title[contenteditable]')
      await expect(title).toHaveText('Your feedback')
      const tab = page.getByRole('button', { name: view, exact: true })
      await tab.click()
      if (view === 'Translations') {
        const dialog = page.getByRole('dialog')
        await expect(
          dialog.getByRole('heading', { name: 'Set your primary language' })
        ).toBeVisible()
        await dialog
          .getByRole('combobox', { name: 'Language' })
          .selectOption({ label: 'English (US)' })
        await dialog.getByRole('button', { name: 'Save' }).click()
        await expect(dialog).toBeHidden()
      }
      await expect(tab).toHaveAttribute('aria-current', 'page')
      await expect(page.getByRole('heading', { name: view, exact: true })).toBeVisible()
      if (view === 'Design') {
        await page.getByText('Customize', { exact: true }).click()
        await expect(page.getByText('Favicon', { exact: true })).toBeVisible()
      } else if (view === 'Logic') {
        await expect(page.locator('.logic-flow')).toContainText('Your feedback')
      } else if (view === 'Translations') {
        await expect(page.getByRole('button', { name: 'Add language' })).toBeEnabled()
      } else if (view === 'Agent') {
        await expect(
          page.getByRole('heading', { name: 'The agent needs an AI model' })
        ).toBeVisible()
        await expect(title).toBeVisible()
      } else {
        await expect(page.getByText('Submit button text', { exact: true })).toBeVisible()
      }
      await page.getByRole('button', { name: 'Questions', exact: true }).click()
      await expect(title).toHaveText('Your feedback')
    }
  )
}
