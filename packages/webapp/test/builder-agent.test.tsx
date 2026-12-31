// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import type { UIMessage, UIMessageChunk } from 'ai'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AgentService, FormService, UnsplashService } from '../src/services'

import i18n from '../src/i18n'
import { Builder } from '../src/pages/form/Builder'
import { useAppStore, useFormStore } from '../src/store'
import type { FormType } from '../src/types'

// The API is mocked. The builder, its stores, the save queue and the chat are real.
let root: Root
let container: HTMLDivElement
let bodies: Any[]
let replies: (UIMessageChunk[] | Response)[]
let saved: UIMessage[]

const text = (value: string): UIMessageChunk[] => [
  { type: 'start-step' },
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: value },
  { type: 'text-end', id: 't' },
  { type: 'finish-step' }
]

let callId = 0
const call = (...tools: [string, object][]): UIMessageChunk[] => [
  { type: 'start-step' },
  ...tools.map(([toolName, input]) => ({
    type: 'tool-input-available' as const,
    toolCallId: `call${++callId}`,
    toolName,
    input
  })),
  { type: 'finish-step' }
]

const form = () =>
  ({
    id: 'form',
    name: 'Survey',
    version: 1,
    drafts: [
      { id: 'a', kind: FieldKindEnum.SHORT_TEXT, title: 'Your name?', properties: null },
      { id: 'b', kind: FieldKindEnum.NUMBER, title: 'Your age?', properties: null },
      { id: 'end', kind: FieldKindEnum.THANK_YOU, title: 'Thanks', properties: null }
    ],
    logics: [],
    variables: [],
    hiddenFields: [],
    settings: { active: true },
    themeSettings: { logo: 'logo.png', theme: { backgroundColor: '#ffffff' } }
  }) as unknown as FormType

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(Element.prototype, { scrollIntoView: () => {} })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  Object.assign(window, {
    heyform: { device: { mobile: false }, enableGoogleFonts: false },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  })
  await i18n.changeLanguage('en')
  localStorage.clear()
  bodies = []
  replies = []
  saved = []
  useAppStore.setState({ modals: new Map() })
  useFormStore.getState().setForm(form())

  vi.spyOn(AgentService, 'model').mockResolvedValue({
    provider: 'openai',
    modelId: 'gpt-6-luna',
    modelName: 'GPT-6 Luna'
  })
  vi.spyOn(AgentService, 'models').mockResolvedValue([])
  vi.spyOn(AgentService, 'chats').mockResolvedValue([])
  vi.spyOn(AgentService, 'create').mockImplementation(async () => `chat${++callId}`)
  vi.spyOn(AgentService, 'chat').mockImplementation(async (_, id) => ({
    id,
    title: 'Earlier',
    updatedAt: new Date().toISOString(),
    messages: saved
  }))
  vi.spyOn(FormService, 'updateFormSchemas').mockImplementation(async input => ({
    drafts: input.drafts,
    version: input.version + 1,
    canPublish: true
  }))
  vi.spyOn(FormService, 'updateTheme').mockResolvedValue(true as Any)
  vi.spyOn(FormService, 'update').mockResolvedValue(true as Any)
  vi.spyOn(FormService, 'updateVariables').mockResolvedValue(true as Any)
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
    bodies.push(JSON.parse(init!.body as string))
    const reply = replies.shift()!
    if (reply instanceof Response) return reply
    // Every request of one reply goes on with the same message
    const start = 'text' in bodies[bodies.length - 1] ? `reply${++callId}` : undefined
    const chunks = [{ type: 'start', messageId: start }, ...reply, { type: 'finish' }]
    return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join(''))
  })

  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const button = (label: string) =>
  [...container.querySelectorAll('button')]
    .reverse()
    .find(b => b.textContent === label || b.getAttribute('aria-label') === label)
const click = (label: string) => act(async () => button(label)!.click())
const waitFor = (check: () => void) => act(() => vi.waitFor(check))
// The save queue waits a moment for more edits
const waitForSave = (check: () => void) => vi.waitFor(check, 3000)
const drafts = () => vi.mocked(FormService.updateFormSchemas).mock.lastCall![0].drafts
const titles = () => drafts().map(({ title }) => [title].flat().join(''))
const panel = () => container.querySelector('aside')!

async function openPanel() {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/workspace/w/project/p/form/form/create']}>
        <Routes>
          <Route
            path="/workspace/:workspaceId/project/:projectId/form/:formId/create"
            element={<Builder form={useFormStore.getState().form!} />}
          />
        </Routes>
      </MemoryRouter>
    )
  )
  await click('Agent')
}

async function open() {
  await openPanel()
  await waitFor(() => expect(container.querySelector('textarea')).toBeTruthy())
}

async function send(value: string) {
  const field = container.querySelector('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('Send')
}

const addEmail = { after: 'a', questions: [{ kind: 'email', title: 'Your email?' }] }

test('edits show up in the form, go back to the model and can be undone', async () => {
  replies = [
    call(['read_form', {}]),
    call(['add_questions', addEmail], ['update_questions', { questions: [{ id: 'gone' }] }]),
    text('Added a question.')
  ]
  await open()
  await send('Ask for an email address')
  await waitFor(() => expect(panel().textContent).toContain('Added a question.'))

  expect(AgentService.create).toHaveBeenCalledWith('w', 'Ask for an email address', 'form')
  expect(bodies).toHaveLength(3)
  expect(bodies[0]).toEqual({ text: 'Ask for an email address' })
  expect(bodies[1].results[0].output).toMatchObject({ name: 'Survey', isPublished: true })
  const [added, failed] = bodies[2].results
  expect(added.output.added[0]).toMatchObject({ kind: 'email', title: 'Your email?' })
  expect(failed.error).toContain('There is no question "gone"')

  // The question that was added is the one that shows
  expect(container.querySelector('.heyform-block-title')!.textContent).toBe('Your email?')
  await waitForSave(() =>
    expect(titles()).toEqual(['Your name?', 'Your email?', 'Your age?', 'Thanks'])
  )

  await click('Undo')
  expect(panel().textContent).toContain('Changes undone')
  await waitForSave(() => expect(titles()).toEqual(['Your name?', 'Your age?', 'Thanks']))
  await click('Redo')
  await waitForSave(() => expect(titles()).toHaveLength(4))
})

test('the theme and display settings are saved at once, without other unsaved changes', async () => {
  replies = [
    call(
      ['update_theme', { buttonBackground: '#123456' }],
      ['update_display_settings', { enableProgress: true }]
    ),
    text('Done.')
  ]
  await open()
  // Still being tried out in the Design view
  const { themeSettings } = useFormStore.getState()
  await act(async () =>
    useFormStore
      .getState()
      .updateThemeSettings({ theme: { ...themeSettings!.theme, backgroundColor: '#eeeeee' } })
  )
  await send('Blue buttons and a progress bar')
  await waitFor(() => expect(panel().textContent).toContain('Done.'))

  const input = vi.mocked(FormService.updateTheme).mock.lastCall![0]
  expect(input).toMatchObject({
    formId: 'form',
    logo: 'logo.png',
    theme: { buttonBackground: '#123456', backgroundColor: '#ffffff' }
  })
  expect(useFormStore.getState().themeSettings!.theme).toMatchObject({
    buttonBackground: '#123456',
    backgroundColor: '#eeeeee'
  })
  expect(FormService.update).toHaveBeenCalledWith('form', { enableProgress: true })
  expect(FormService.updateFormSchemas).not.toHaveBeenCalled()

  await click('Undo')
  await waitFor(() =>
    expect(FormService.update).toHaveBeenLastCalledWith('form', { enableProgress: false })
  )
  expect(useFormStore.getState().form!.settings!.active).toBe(true)
})

test('a photo the agent searched for is placed, reported to Unsplash and can be undone', async () => {
  const photo = {
    id: 'cafe',
    url: 'https://images.unsplash.com/cafe',
    downloadUrl: 'https://api.unsplash.com/photos/cafe/download?ixid=1',
    description: 'A cafe',
    author: 'Ana',
    authorUrl: 'https://unsplash.com/@ana'
  }
  const trackDownload = vi.spyOn(UnsplashService, 'trackDownload').mockResolvedValue(true as Any)
  const input = { queries: ['cafe'] }
  const place = (id: string): [string, object] => [
    'update_questions',
    { questions: [{ id: 'a', image: { id } }] }
  ]
  replies = [
    [
      { type: 'start-step' },
      { type: 'tool-input-available', toolCallId: 's', toolName: 'search_photos', input },
      {
        type: 'tool-output-available',
        toolCallId: 's',
        output: { searches: [{ query: 'cafe', photos: [photo] }] }
      },
      { type: 'finish-step' },
      ...call(place('cafe'), place('https://evil.test/x.png'))
    ],
    text('Added a photo.'),
    // It still knows the photo later on
    call(['update_display_settings', { linkPreviewImage: 'cafe' }]),
    text('Also in the preview.')
  ]
  await open()
  await send('Add a photo of a cafe')
  await waitFor(() => expect(panel().textContent).toContain('Added a photo.'))

  expect(bodies[1].results[1].error).toContain('There is no image "https://evil.test/x.png"')
  const layout = () => (drafts()[0] as Any).layout
  await waitForSave(() => expect(layout()?.mediaUrl).toBe(photo.url))
  expect(trackDownload.mock.calls).toEqual([[photo.downloadUrl]])
  await click('Undo')
  await waitForSave(() => expect(layout()?.mediaUrl).toBeUndefined())

  await send('And in the link preview')
  await waitFor(() => expect(panel().textContent).toContain('Also in the preview.'))
  expect(FormService.update).toHaveBeenLastCalledWith('form', { metaOGImageUrl: photo.url })
  await click('Undo')
  await waitFor(() =>
    expect(FormService.update).toHaveBeenLastCalledWith('form', { metaOGImageUrl: '' })
  )
})

test('images the agent made are placed and can be undone together', async () => {
  const trackDownload = vi.spyOn(UnsplashService, 'trackDownload')
  const images = ['tea', 'coffee'].map(id => ({
    id,
    url: `https://heyform.test/${id}.jpg`,
    prompt: id
  }))
  replies = [
    [
      { type: 'start-step' },
      {
        type: 'tool-input-available',
        toolCallId: 'g',
        toolName: 'generate_images',
        input: { prompts: ['tea', 'coffee', 'water'] }
      },
      {
        type: 'tool-output-available',
        toolCallId: 'g',
        output: { images, failed: [{ prompt: 'water', error: 'No luck' }] }
      },
      { type: 'finish-step' },
      ...call([
        'add_questions',
        {
          questions: [
            {
              kind: 'picture_choice',
              title: 'Drink?',
              choices: images.map(({ id }) => ({ label: id, image: id }))
            }
          ]
        }
      ])
    ],
    text('Drew them.')
  ]
  await open()
  await send('Ask for a drink, with drawings')
  await waitFor(() => expect(panel().textContent).toContain('Drew them.'))
  const added = () => drafts().find(field => (field as Any).kind === 'picture_choice') as Any
  await waitForSave(() => expect(added()).toBeDefined())
  expect(added().properties.choices.map((choice: Any) => choice.image)).toEqual(
    images.map(({ url }) => url)
  )
  expect(trackDownload).not.toHaveBeenCalled()
  await click('Undo')
  await waitForSave(() => expect(added()).toBeUndefined())
})

test('a theme that could not be saved goes back', async () => {
  vi.mocked(FormService.updateTheme).mockRejectedValue(new Error('No connection'))
  replies = [call(['update_theme', { buttonBackground: '#123456' }]), text('Done.')]
  await open()
  const before = useFormStore.getState().themeSettings!.theme
  await send('Blue buttons')
  await waitFor(() => expect(panel().textContent).toContain('Done.'))
  await waitFor(() => expect(useFormStore.getState().themeSettings!.theme).toEqual(before))
})

test('results are sent again when the model fails after an edit', async () => {
  replies = [
    call(['add_questions', addEmail]),
    [{ type: 'start-step' }, { type: 'error', errorText: 'The model is busy' }],
    text('Added a question.')
  ]
  await open()
  await send('Ask for an email address')
  await waitFor(() => expect(panel().textContent).toContain('The model is busy'))
  await click('Retry')
  await waitFor(() => expect(panel().textContent).toContain('Added a question.'))
  expect(bodies[2]).toEqual(bodies[1])
  // And the question is only there once
  await waitForSave(() => expect(titles()).toHaveLength(4))
})

// A reply that stays open, to look at what happens in the middle of it
function openReply() {
  let send!: (...chunks: object[]) => void
  let isCanceled = false
  const stream = new ReadableStream({
    start: controller => {
      send = (...chunks) =>
        chunks.forEach(chunk =>
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`))
        )
    },
    cancel: () => void (isCanceled = true)
  })
  replies = [new Response(stream)]
  return { send: (...chunks: object[]) => act(async () => send(...chunks)), left: () => isCanceled }
}

test('a stopped reply does not go on, and its edits can be undone', async () => {
  const reply = openReply()
  await open()
  await send('Ask for an email address')
  await reply.send({ type: 'start', messageId: 'stopped' }, ...call(['add_questions', addEmail]))
  await waitFor(() => expect(container.textContent).toContain('Your email?'))
  await click('Stop')
  await waitFor(() => expect(button('Send')).toBeTruthy())
  expect(bodies).toHaveLength(1)
  expect(button('Undo')).toBeTruthy()

  // What it did goes along with the next message
  replies = [text('Sure.')]
  await send('Thanks')
  await waitFor(() => expect(panel().textContent).toContain('Sure.'))
  expect(bodies[1].text).toBe('Thanks')
  expect(bodies[1].results[0].output.added).toHaveLength(1)
})

test('the agent works on while another view is open, and stops when the builder closes', async () => {
  const reply = openReply()
  await open()
  await send('Ask for an email address')
  await click('Questions')
  await reply.send({ type: 'start', messageId: 'away' }, ...call(['add_questions', addEmail]))
  await waitForSave(() => expect(titles()).toHaveLength(4))
  // Without moving the person to another question
  expect(container.querySelector('.heyform-block-title')!.textContent).toBe('Your name?')
  await click('Agent')
  await waitFor(() => expect(button('Stop')).toBeTruthy())

  await act(async () => root.unmount())
  root = createRoot(container)
  await vi.waitFor(() => expect(reply.left()).toBe(true))
  expect(bodies).toHaveLength(1)
})

test('files go with the first message, unless the builder closes while they are uploaded', async () => {
  const uploads: ((part: object) => void)[] = []
  const attach = vi
    .spyOn(AgentService, 'attach')
    .mockImplementation(() => new Promise(done => uploads.push(done as Any)))
  const remove = vi.spyOn(AgentService, 'delete').mockResolvedValue(true)
  const part = { type: 'file', mediaType: 'application/pdf', filename: 'form.pdf', url: '/x/file1' }
  const sendFile = async () => {
    const input = container.querySelector<HTMLInputElement>('input[type="file"][multiple]')!
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'form.pdf')] })
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
    await send('Rebuild this form')
    await vi.waitFor(() => expect(uploads).toHaveLength(1))
  }

  replies = [text('Rebuilt.')]
  await open()
  await sendFile()
  // Everything stays until it is sent
  expect(container.querySelector('textarea')!.value).toBe('Rebuild this form')
  await act(async () => uploads.shift()!(part))
  await waitFor(() => expect(panel().textContent).toContain('Rebuilt.'))
  expect(AgentService.create).toHaveBeenCalledWith('w', 'Rebuild this form', 'form')
  expect(bodies).toEqual([{ text: 'Rebuild this form', files: ['file1'] }])

  await click('New chat')
  await sendFile()
  const chatId = attach.mock.lastCall![1]
  await act(async () => root.unmount())
  root = createRoot(container)
  uploads.shift()!(part)
  await vi.waitFor(() => expect(remove).toHaveBeenCalledWith('w', chatId))
  expect(bodies).toHaveLength(1)
})

test('the latest chat about the form opens, and none of its edits run again', async () => {
  const chats = ['Latest', 'Older'].map(title => ({
    id: title.toLowerCase(),
    title,
    updatedAt: new Date().toISOString()
  }))
  vi.mocked(AgentService.chats).mockResolvedValue(chats)
  saved = [
    { id: 'q', role: 'user', parts: [{ type: 'text', text: 'Ask for an email address' }] },
    {
      id: 'r',
      role: 'assistant',
      parts: [
        { type: 'step-start' },
        {
          type: 'tool-add_questions',
          toolCallId: 'old',
          state: 'input-available',
          input: addEmail
        }
      ]
    }
  ]
  await open()
  expect(AgentService.chats).toHaveBeenCalledWith('w', 'form')
  await waitFor(() => expect(panel().textContent).toContain('Ask for an email address'))
  expect(AgentService.chat).toHaveBeenCalledWith('w', 'latest')
  expect(button('Undo')).toBeUndefined()
  expect(bodies).toEqual([])
  expect(FormService.updateFormSchemas).not.toHaveBeenCalled()

  await click('Chats')
  await waitFor(() => expect(button('Older')).toBeTruthy())
  await click('Older')
  await waitFor(() => expect(AgentService.chat).toHaveBeenLastCalledWith('w', 'older'))
  await click('New chat')
  expect(panel().textContent).toContain('What would you like to change?')
})

test('a new chat stays open when the latest one loads after it', async () => {
  let loaded = (_: Any) => {}
  vi.mocked(AgentService.chats).mockReturnValue(new Promise(resolve => (loaded = resolve)))
  saved = [{ id: 'm', role: 'user', parts: [{ type: 'text', text: 'Earlier message' }] }]
  await openPanel()
  expect(container.querySelector('textarea')).toBeNull()

  await click('New chat')
  await act(async () => loaded([{ id: 'old', title: 'Earlier', updatedAt: '' }]))
  expect(panel().textContent).toContain('What would you like to change?')

  replies = [text('Hello.')]
  await send('Hi')
  await waitFor(() => expect(panel().textContent).toContain('Hello.'))
  expect(AgentService.create).toHaveBeenCalledWith('w', 'Hi', 'form')
  expect(panel().textContent).not.toContain('Earlier message')
})

// The agent adds a question and asks to publish in one go
const addAndPublish = () => {
  const tools = call(['add_questions', addEmail], ['publish_form', {}])
  const { toolCallId } = tools[2] as { toolCallId: string }
  const approval = { type: 'tool-approval-request' as const, approvalId: 'ok', toolCallId }
  const published = { type: 'tool-output-available' as const, toolCallId, output: {} }
  return [
    [...tools.slice(0, 3), approval, tools[3]],
    [published, ...text('It is live.')]
  ]
}

test('publishing waits for the person and then for the latest edit to be saved', async () => {
  let finishSave = () => {}
  vi.mocked(FormService.updateFormSchemas).mockImplementation(
    input =>
      new Promise(
        resolve =>
          (finishSave = () => resolve({ drafts: input.drafts, version: 2, canPublish: true }))
      )
  )
  // Publishing advances the version past the saved draft's
  const published = { name: 'Survey', settings: { active: true }, canPublish: false, version: 3 }
  vi.spyOn(FormService, 'detail').mockResolvedValue(published as Any)
  replies = addAndPublish()
  await open()
  await send('Ask for an email address and publish')
  await waitFor(() => expect(button('Approve')).toBeTruthy())
  expect(bodies).toHaveLength(1)

  await click('Approve')
  await waitForSave(() => expect(titles()).toHaveLength(4))
  expect(bodies).toHaveLength(1)
  await act(async () => finishSave())
  await waitFor(() => expect(panel().textContent).toContain('It is live.'))
  expect(bodies[1].approvals).toEqual([{ id: 'ok', approved: true }])
  await waitFor(() => expect(useFormStore.getState().form!.canPublish).toBe(false))
  // Later saves send the published version, so the server doesn't reject them as stale
  expect(useFormStore.getState().form!.version).toBe(3)
})

test('nothing is published when the latest edit could not be saved', async () => {
  vi.mocked(FormService.updateFormSchemas).mockRejectedValue(new Error('No connection'))
  replies = addAndPublish()
  await open()
  await send('Ask for an email address and publish')
  await waitFor(() => expect(button('Approve')).toBeTruthy())
  await waitForSave(() => expect(FormService.updateFormSchemas).toHaveBeenCalled())
  await click('Approve')
  await waitFor(() => expect(panel().textContent).toContain("Your latest edits aren't saved yet"))
  expect(bodies).toHaveLength(1)
})
