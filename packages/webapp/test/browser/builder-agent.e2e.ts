import type { Page } from '@playwright/test'

import { createSurvey, expect, test } from './fixtures'

// Only the model is made up: it answers each request with the next of these replies. The builder,
// the chat and the saving are real.
async function mockModel(page: Page, replies: object[][]) {
  const requests: { text?: string; files?: string[]; results?: { output: unknown }[] }[] = []
  await page.route('**/graphql', route => {
    const { operationName } = route.request().postDataJSON()
    const model = { provider: 'openai', modelId: 'model', modelName: 'Test model' }
    if (operationName === 'agentModel')
      return route.fulfill({ json: { data: { agentModel: model } } })
    if (operationName !== 'agentModels') return route.continue()
    const reads = { images: true, pdfs: false }
    const models = [{ id: 'model', name: 'Test model', maker: 'openai', efforts: [], ...reads }]
    const agentModels = [{ provider: 'openai', name: 'OpenAI', models, error: null }]
    return route.fulfill({ json: { data: { agentModels } } })
  })
  await page.route('**/agent/chats/*/messages', async route => {
    requests.push(route.request().postDataJSON())
    // As long as a new chat takes to open. Later it would be read from the server.
    await new Promise(resolve => setTimeout(resolve, 500))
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

// Twice as wide as high, red on the left. A camera held upright says to turn it to the right, and
// where it was.
async function takePhoto(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 4000, height: 2000 })
    const context = canvas.getContext('2d')!
    context.fillStyle = '#00f'
    context.fillRect(0, 0, 4000, 2000)
    context.fillStyle = '#f00'
    context.fillRect(0, 0, 2000, 2000)
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  const jpeg = Buffer.from(base64, 'base64')
  const exif = Buffer.concat([
    Buffer.from(
      'Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0',
      'latin1'
    ),
    Buffer.from('51.4816,-3.1791')
  ])
  const start = Buffer.from([0xff, 0xe1, 0, exif.length + 2])
  return Buffer.concat([jpeg.subarray(0, 2), start, exif, jpeg.subarray(2)])
}

for (const place of ['the builder', 'the Agent page']) {
  test(
    `files can be attached in ${place}, and photos are sent upright without their location`,
    { tag: [place === 'the builder' ? '@route:FormBuilder' : '@route:AgentRoute', '@mock'] },
    async ({ page, baseURL }) => {
      const survey = await createSurvey()
      await page.context().addCookies(survey.cookies.map(cookie => ({ ...cookie, url: baseURL! })))
      const requests = await mockModel(page, [
        [
          { type: 'text-start', id: 'text' },
          { type: 'text-delta', id: 'text', delta: 'That is red and blue.' },
          { type: 'text-end', id: 'text' }
        ]
      ])

      if (place === 'the builder') {
        await page.goto(survey.formPath + '/create')
        await page.getByRole('button', { name: 'Agent', exact: true }).click()
      } else await page.goto(survey.workspacePath + '/agent')

      const photo = { name: 'IMG 1.JPG', mimeType: 'image/jpeg', buffer: await takePhoto(page) }
      const text = { name: 'Questions.txt', mimeType: 'text/plain', buffer: Buffer.from('Name?') }
      const pdf = { name: 'Form.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') }
      const send = page.getByRole('button', { name: 'Send' })
      const chooser = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Attach files' }).click()
      await (await chooser).setFiles([photo, text, pdf])
      await expect(page.getByRole('img', { name: 'IMG 1.jpg' })).toBeVisible()
      await expect(page.getByRole('alert')).toContainText("Test model can't read PDFs.")
      await expect(send).toBeDisabled()
      await page.getByRole('button', { name: 'Remove Form.pdf' }).click()
      await page.getByPlaceholder('Message Agent…').fill('What is this?')
      await send.click()
      await expect(page.getByText('That is red and blue.')).toBeVisible()
      expect(requests).toHaveLength(1)
      expect(requests[0].text).toBe('What is this?')
      expect(requests[0].files).toHaveLength(2)

      const chat = page.getByRole('log')
      const document = chat.getByRole('link', { name: 'Questions.txt' })
      const saved = await page.request.get((await document.getAttribute('href'))!)
      expect(await saved.text()).toBe('Name?')

      const image = chat.getByRole('img', { name: 'IMG 1.jpg' })
      const bytes = await (await page.request.get((await image.getAttribute('src'))!)).body()
      expect(bytes.includes('51.4816')).toBe(false)
      const sent = await image.evaluate(async (element: HTMLImageElement) => {
        await element.decode()
        const { naturalWidth: width, naturalHeight: height } = element
        const canvas = Object.assign(window.document.createElement('canvas'), { width, height })
        const context = canvas.getContext('2d')!
        context.drawImage(element, 0, 0)
        const isRed = (y: number) => context.getImageData(width / 2, y, 1, 1).data[0] > 200
        return { width, height, top: isRed(100), bottom: isRed(height - 100) }
      })
      expect(sent).toEqual({ width: 1000, height: 2000, top: true, bottom: false })
    }
  )
}
