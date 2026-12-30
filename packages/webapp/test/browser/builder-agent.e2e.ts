import type { Page } from '@playwright/test'

import { createSurvey, expect, test } from './fixtures'

// Only the model is made up: it answers each request with the next of these replies. The builder,
// the chat and the saving are real.
async function mockModel(page: Page, replies: object[][]) {
  const requests: { text?: string; results?: { output: unknown }[] }[] = []
  await page.route('**/graphql', route => {
    const { operationName } = route.request().postDataJSON()
    const model = { provider: 'openai', modelId: 'model', modelName: 'Test model' }
    if (operationName === 'agentModel')
      return route.fulfill({ json: { data: { agentModel: model } } })
    if (operationName !== 'agentModels') return route.continue()
    const models = [{ id: 'model', name: 'Test model', maker: 'openai', efforts: [] }]
    const agentModels = [{ provider: 'openai', name: 'OpenAI', models, error: null }]
    return route.fulfill({ json: { data: { agentModels } } })
  })
  await page.route('**/agent/chats/*/messages', route => {
    requests.push(route.request().postDataJSON())
    const steps = [{ type: 'start-step' }, ...replies.shift()!, { type: 'finish-step' }]
    // Results go on with the message that asked for them
    const start = { type: 'start', ...(requests.length === 1 && { messageId: 'reply' }) }
    return route.fulfill({
      contentType: 'text/event-stream',
      headers: { 'x-vercel-ai-ui-message-stream': 'v1' },
      body: [start, ...steps, { type: 'finish' }]
        .map(chunk => `data: ${JSON.stringify(chunk)}\n\n`)
        .join('')
    })
  })
  return requests
}

const call = (toolName: string, input: object) => ({
  type: 'tool-input-available',
  toolCallId: toolName,
  toolName,
  input
})

test(
  'the agent edits the open form, and the edit can be undone, redone and is saved',
  { tag: ['@route:FormBuilder', '@mock'] },
  async ({ page, baseURL }) => {
    const survey = await createSurvey()
    await page.context().addCookies(survey.cookies.map(cookie => ({ ...cookie, url: baseURL! })))
    const email = { kind: 'email', title: 'Your email?' }
    const requests = await mockModel(page, [
      [
        call('add_questions', { after: 'comment', questions: [email] }),
        call('update_theme', { buttonBackground: '#123456' })
      ],
      [
        { type: 'text-start', id: 'text' },
        { type: 'text-delta', id: 'text', delta: 'Added a question.' },
        { type: 'text-end', id: 'text' }
      ]
    ])

    await page.goto(survey.formPath + '/create')
    await page.getByRole('button', { name: 'Agent', exact: true }).click()
    await page.getByPlaceholder('Message Agent…').fill('Ask for an email address')
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(page.getByText('Added a question.')).toBeVisible()

    const title = page.locator('.heyform-block-title[contenteditable]')
    await expect(title).toHaveText('Your email?')
    expect(requests).toMatchObject([
      { text: 'Ask for an email address' },
      { results: [{ output: { added: [email] } }, { output: { theme: {} } }] }
    ])

    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByText('Changes undone')).toBeVisible()
    await expect(title).toHaveText('Your feedback')

    const saved = page.waitForResponse(response => {
      const { operationName, variables } = response.request().postDataJSON() ?? {}
      return operationName === 'updateFormSchemas' && variables.input.drafts.length === 3
    })
    await page.getByRole('button', { name: 'Redo' }).click()
    expect((await (await saved).json()).errors).toBeUndefined()

    await page.reload()
    await page.getByRole('button', { name: 'Questions', exact: true }).click()
    await page.getByText('Your email?').first().click()
    await expect(title).toHaveText('Your email?')
  }
)
