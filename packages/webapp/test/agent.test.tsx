// @vitest-environment jsdom
import type { UIMessage, UIMessageChunk } from 'ai'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AgentService } from '../src/services'

import i18n from '../src/i18n'
import Agent from '../src/pages/workspace/Agent'
import { formatDuration, getRunningChat } from '../src/pages/workspace/Agent/chat'
import { useAIModelsStore, useWorkspaceStore } from '../src/store'
import type { AgentModelsType, WorkspaceType } from '../src/types'

let root: Root
let container: HTMLDivElement
let history: UIMessage[]
let bodies: object[]
let replies: (UIMessageChunk[] | Response)[]

const text = (value: string): UIMessageChunk[] => [
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: value },
  { type: 'text-end', id: 't' }
]

const groups: AgentModelsType[] = [
  {
    provider: 'openai',
    name: 'OpenAI',
    models: [{ id: 'gpt-6-luna', name: 'GPT-6 Luna', efforts: ['low', 'high'] }]
  },
  {
    provider: 'openrouter',
    name: 'OpenRouter',
    models: [
      {
        id: 'anthropic/claude-opus-5.6',
        name: 'Claude Opus 5.6',
        maker: 'Anthropic',
        efforts: ['low', 'xhigh']
      },
      { id: 'qwen/qwen-4', name: 'Qwen 4', maker: 'Qwen', efforts: [] }
    ]
  }
]

beforeEach(async () => {
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  })
  Element.prototype.scrollIntoView = () => {}
  await i18n.changeLanguage('en')
  history = []
  bodies = []
  replies = []

  const chat = { id: 'chat', title: 'Open forms', updatedAt: new Date().toISOString() }
  vi.spyOn(AgentService, 'model').mockResolvedValue({
    provider: 'openai',
    modelId: 'gpt-6-luna',
    modelName: 'GPT-6 Luna'
  })
  vi.spyOn(AgentService, 'models').mockResolvedValue(groups)
  localStorage.clear()
  useWorkspaceStore.getState().selectWorkspace('workspace')
  useAIModelsStore.setState({ lists: {}, preferences: {} })
  vi.spyOn(AgentService, 'chats').mockResolvedValue([chat])
  vi.spyOn(AgentService, 'chat').mockImplementation(async () => ({ ...chat, messages: history }))
  vi.spyOn(AgentService, 'create').mockResolvedValue('chat')
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    expect(url).toBe('/api/workspaces/workspace/agent/chats/chat/messages')
    bodies.push(JSON.parse(init!.body as string))
    const reply = replies.shift()!
    if (reply instanceof Response) return reply
    const chunks = [{ type: 'start', messageId: 'reply' }, ...reply, { type: 'finish' }]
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
})

const Settings = () => <>AI Agent settings at {useLocation().pathname}</>

async function open(path: string) {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/workspace/:workspaceId/agent/:chatId?" element={<Agent />} />
          <Route path="/workspace/:workspaceId/settings/ai-agent/:page?" element={<Settings />} />
        </Routes>
      </MemoryRouter>
    )
  )
}

// Its label starts with what it chooses and goes on with what is chosen
function labelled(start: string) {
  return document.querySelector<HTMLElement>(`button[aria-label^="${start}"]`) ?? undefined!
}

function button(label: string) {
  return Array.from(container.querySelectorAll('button')).find(
    b => b.textContent === label || b.getAttribute('aria-label') === label
  )
}

async function click(label: string) {
  await act(async () => button(label)!.click())
}

async function waitFor(check: () => void) {
  await act(() => vi.waitFor(check))
}

async function type(value: string) {
  const field = container.querySelector('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('Send')
}

test.each(['model', 'models'] as const)(
  'retries a failed %s request before showing the composer',
  async method => {
    vi.mocked(AgentService[method]).mockRejectedValueOnce(new Error('Network offline'))
    await open('/workspace/workspace/agent')
    expect(container.textContent).toContain('Network offline')
    expect(container.querySelector('textarea')).toBeNull()
    await click('Retry')
    expect(AgentService[method]).toHaveBeenCalledTimes(2)
    expect(container.querySelector('textarea')).not.toBeNull()
  }
)

test('the mobile chat list can be closed without navigating', async () => {
  await open('/workspace/workspace/agent')
  await click('Chats')
  const list = container.querySelector('aside')!
  expect(list.className).not.toContain('max-lg:hidden')
  expect(button('Close')!.className).toContain('lg:hidden')
  await click('Close')
  expect(list.className).toContain('max-lg:hidden')
})

test('without a model, owners are sent to the settings and members to an owner', async () => {
  vi.mocked(AgentService.model).mockResolvedValue(null)
  const isOwner = (value: boolean) =>
    useWorkspaceStore.setState({ workspace: { id: 'workspace', isOwner: value } as WorkspaceType })

  isOwner(false)
  await open('/workspace/workspace/agent')
  expect(container.textContent).toContain('Ask an owner of this workspace')
  expect(button('Choose model')).toBeUndefined()
  expect(container.querySelector('textarea')).toBeNull()

  await act(async () => isOwner(true))
  expect(container.textContent).toContain('Connect an AI provider with your own key')
  await click('Choose model')
  expect(container.textContent).toBe('AI Agent settings at /workspace/workspace/settings/ai-agent')
})

test('without a provider, there is nothing but a way to add one', async () => {
  vi.mocked(AgentService.model).mockResolvedValue(null)
  vi.mocked(AgentService.models).mockResolvedValue([])
  useWorkspaceStore.setState({ workspace: { id: 'workspace', isOwner: true } as WorkspaceType })

  await open('/workspace/workspace/agent')
  await waitFor(() => expect(button('Add provider')).toBeTruthy())
  expect(container.querySelector('header')!.className).toContain('hidden')
  expect(container.querySelector('a[aria-label="New chat"]')).toBeNull()
  expect(container.querySelector('input[type=search]')).toBeNull()
  expect(container.textContent).not.toContain('Your chats show up here')
  await click('Add provider')
  expect(container.textContent).toBe(
    'AI Agent settings at /workspace/workspace/settings/ai-agent/providers'
  )
})

const reply = (metadata: object, parts: object[] = [{ type: 'text', text: 'Two.' }]) => ({
  id: 'r',
  role: 'assistant',
  parts,
  metadata
})
const question = { id: 'q', role: 'user', parts: [{ type: 'text', text: 'How many?' }] }
const opus = {
  provider: 'openrouter',
  modelId: 'anthropic/claude-opus-5.6',
  modelName: 'Claude Opus 5.6'
}

const items = () => [...document.querySelectorAll<HTMLElement>('[cmdk-item]')]
// The picker shows one provider at a time
const showProvider = async (name: string) => {
  await act(async () =>
    labelled('Show models').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
  )
  const menu = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  await act(async () => menu.find(item => item.textContent === name)!.click())
}
const pickModel = async (name: string, provider: string) => {
  await act(async () => labelled('Model:').click())
  await showProvider(provider)
  await act(async () =>
    items()
      .find(item => item.textContent!.startsWith(name))!
      .click()
  )
}
const openLevels = () =>
  act(async () => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    labelled('Thinking:').dispatchEvent(event)
  })
const levels = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]

test('a model and thinking level can be picked, and the next chat starts with them', async () => {
  replies = [text('Two.'), text('Still two.')]
  await open('/workspace/workspace/agent')
  await waitFor(() => expect(labelled('Thinking:').textContent).toBe('Auto'))
  expect(labelled('Model:').textContent).toBe('GPT-6 Luna')

  await act(async () => labelled('Model:').click())
  // The provider of the chosen model
  expect(labelled('Show models').textContent).toBe('OpenAI')
  expect(items().map(item => item.textContent)).toEqual(['GPT-6 LunaDefault'])
  await showProvider('OpenRouter')
  expect(items().map(item => item.textContent)).toEqual(['Claude Opus 5.6Anthropic', 'Qwen 4Qwen'])
  // A favorite is shown first the next time
  await act(async () => labelled('Add Qwen 4 to favorites').click())
  await act(async () => labelled('Model:').click())
  await act(async () => labelled('Model:').click())
  expect(labelled('Show models').textContent).toBe('Favorites')
  expect(items().map(item => item.textContent)).toEqual(['Qwen 4Qwen'])
  await act(async () => labelled('Model:').click())
  await pickModel('Claude Opus 5.6', 'OpenRouter')

  await openLevels()
  expect(levels().map(item => item.textContent)).toEqual(['Thinking', 'Auto', 'Low', 'Extra high'])
  await act(async () => levels()[3].click())
  await type('How many?')
  await waitFor(() => expect(container.textContent).toContain('Two.'))
  const { modelName: _, ...model } = opus
  expect(bodies[0]).toEqual({ text: 'How many?', model, effort: 'xhigh' })

  // This one has no levels. The level is kept for a model that does.
  await pickModel('Qwen 4', 'OpenRouter')
  expect(labelled('Thinking:')).toBeUndefined()
  await pickModel('GPT-6 Luna', 'OpenAI')
  expect(labelled('Thinking:').textContent).toBe('Auto')
  await type('And now?')
  await waitFor(() => expect(container.textContent).toContain('Still two.'))
  // The default isn't sent, so it's the server that decides.
  expect(bodies[1]).toEqual({ text: 'And now?' })
})

test('a chat goes on with its own model, or the default once that is gone', async () => {
  history = [question, reply({ ...opus, effort: 'low', duration: 2000 })] as UIMessage[]
  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(labelled('Thinking:')?.textContent).toBe('Low'))
  expect(labelled('Model:').textContent).toBe('Claude Opus 5.6')
  expect(container.querySelector('[role="log"]')!.textContent).toContain('Claude Opus 5.6 · Low')

  await act(async () => root.unmount())
  root = createRoot(container)
  // The list kept in the browser has expired
  useAIModelsStore.setState({ lists: {} })
  vi.mocked(AgentService.models).mockResolvedValue(groups.slice(0, 1))
  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(labelled('Model:').textContent).toBe('GPT-6 Luna'))

  // Its provider only has a problem right now
  await act(async () => root.unmount())
  root = createRoot(container)
  // The list kept in the browser has expired
  useAIModelsStore.setState({ lists: {} })
  vi.mocked(AgentService.models).mockResolvedValue([
    groups[0],
    { ...groups[1], models: [], error: "This provider can't be reached right now" }
  ])
  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(labelled('Thinking:')).toBeUndefined())
  expect(labelled('Model:').textContent).toBe('Claude Opus 5.6')
})

test('only owners get a link to the settings in the list of models', async () => {
  const isOwner = (value: boolean) =>
    useWorkspaceStore.setState({ workspace: { id: 'workspace', isOwner: value } as WorkspaceType })
  const link = () => document.querySelector<HTMLAnchorElement>('a[href$="/settings/ai-agent"]')

  isOwner(false)
  await open('/workspace/workspace/agent')
  await act(async () => labelled('Model:').click())
  expect(document.querySelector('[cmdk-list]')).toBeTruthy()
  expect(link()).toBeNull()
  await act(async () => isOwner(true))
  await act(async () => link()!.click())
  expect(container.textContent).toBe('AI Agent settings at /workspace/workspace/settings/ai-agent')
})

test('shows a thinking status without exposing detailed reasoning text', async () => {
  let finish = () => {}
  const encode = (chunk: object) => new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`)
  replies = [
    new Response(
      new ReadableStream({
        start(controller) {
          const send = (chunk: object) => controller.enqueue(encode(chunk))
          send({ type: 'start', messageId: 'reply', messageMetadata: opus })
          send({ type: 'reasoning-start', id: 'r' })
          send({ type: 'reasoning-delta', id: 'r', delta: 'Counting the forms' })
          finish = () => {
            send({ type: 'reasoning-end', id: 'r' })
            text('Two.').forEach(send)
            send({ type: 'finish', messageMetadata: { ...opus, duration: 4000 } })
            controller.close()
          }
        }
      })
    )
  ]
  await open('/workspace/workspace/agent')
  await type('How many?')
  await waitFor(() => expect(container.textContent).toContain('Thinking…'))
  expect(container.textContent).not.toContain('Counting the forms')
  expect(getRunningChat('workspace', 'chat')).toBeTruthy()
  expect(getRunningChat('another-workspace', 'chat')).toBeUndefined()
  await act(async () => finish())
  await waitFor(() => expect(container.textContent).toContain('Thought for 4s'))
  expect(container.textContent).not.toContain('Counting the forms')
  expect(button('Thought for 4s')).toBeUndefined()
})

test('collapses consecutive reasoning parts into a single Thinking step among tools', async () => {
  history = [
    question,
    reply({ ...opus, duration: 29_000 }, [
      {
        type: 'tool-list_projects',
        toolCallId: 'c1',
        state: 'output-available',
        input: {},
        output: []
      },
      {
        type: 'reasoning',
        text: '**Creating quiz questions**\n\nDetailed thoughts 1',
        state: 'done'
      },
      { type: 'reasoning', text: '**Designing a quiz**\n\nDetailed thoughts 2', state: 'done' },
      {
        type: 'tool-create_form',
        toolCallId: 'c2',
        state: 'output-available',
        input: {},
        output: {}
      },
      {
        type: 'tool-update_form_drafts',
        toolCallId: 'c3',
        state: 'output-available',
        input: {},
        output: {},
        approval: { id: 'a1', requestReason: 'Get Started / Quiz', approved: true }
      },
      { type: 'reasoning', text: '', state: 'done' },
      { type: 'text', text: 'Done.' }
    ])
  ] as UIMessage[]

  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(button('Worked for 29s')).toBeTruthy())
  await click('Worked for 29s')
  const items = Array.from(container.querySelectorAll('[role="log"] ul li')).map(
    li => li.textContent
  )
  expect(items).toEqual([
    'List projects',
    'Thinking',
    'Create a form',
    'Edit questions · Get Started / Quiz'
  ])
  expect(container.textContent).not.toContain('Detailed thoughts')
})

test('the last reply can be written again, unless it changed something', async () => {
  history = [question, reply({ ...opus, changed: false })] as UIMessage[]
  replies = [
    new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 }),
    text('Three.')
  ]
  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(button('Retry')).toBeTruthy())
  await pickModel('GPT-6 Luna', 'OpenAI')
  await click('Retry')
  await waitFor(() => expect(container.textContent).toContain('Too many requests'))
  // The server still has the old reply, so it has to hear the same thing again.
  await click('Retry')
  await waitFor(() => expect(container.textContent).toContain('Three.'))
  expect(bodies).toEqual([{ regenerate: true }, { regenerate: true }])
  expect(container.textContent).not.toContain('Two.')

  await act(async () => root.unmount())
  root = createRoot(container)
  history = [question, reply({ ...opus, changed: true })] as UIMessage[]
  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(button('Copy')).toBeTruthy())
  expect(button('Retry')).toBeUndefined()
})

test('a first message starts a chat, and approving a change only sends the answer', async () => {
  const form = { toolCallId: 'call', toolName: 'trash_form', input: { formId: 'f1', note: 'old' } }
  replies = [
    [
      { type: 'start-step' },
      { type: 'tool-input-available', ...form },
      {
        type: 'tool-approval-request',
        approvalId: 'approval',
        toolCallId: 'call',
        reason: 'Onboarding Survey'
      },
      { type: 'finish-step' }
    ],
    [
      { type: 'tool-output-available', toolCallId: 'call', output: true },
      { type: 'start-step' },
      ...text('It is in the trash.')
    ]
  ]

  await open('/workspace/workspace/agent')
  await type('Remove the survey')
  await waitFor(() => expect(button('Approve')).toBeTruthy())

  expect(AgentService.create).toHaveBeenCalledWith('workspace', 'Remove the survey')
  expect(bodies).toEqual([{ text: 'Remove the survey' }])
  const group = container.querySelector('[role="group"]')!.textContent
  expect(group).toContain('Move a form to trashOnboarding Survey')
  expect(group).toContain('note: old')
  expect(group).not.toContain('f1')

  await click('Approve')
  await waitFor(() => expect(container.textContent).toContain('It is in the trash.'))
  expect(bodies[1]).toEqual({ approvals: [{ id: 'approval', approved: true }] })
  expect(button('Approve')).toBeUndefined()
})

test('bulk approval leaves invitations and removals for individual decisions', async () => {
  const tools = [
    'rename_form',
    'rename_project',
    'invite_members',
    'trash_form',
    'remove_member',
    'delete_form'
  ]
  history = [
    question,
    reply(
      opus,
      tools.map(name => ({
        type: `tool-${name}`,
        toolCallId: name,
        input: {},
        state: 'approval-requested',
        approval: { id: name, requestReason: name }
      }))
    )
  ] as UIMessage[]
  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(button('Approve all')).toBeTruthy())
  // The chat throttles updates to the approval list.
  vi.useFakeTimers()
  try {
    await click('Approve all')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50)
    })
    const group = container.querySelector('[role="group"]')!
    expect(group.querySelectorAll('li')).toHaveLength(4)
    expect(button('Approve all')).toBeUndefined()
    expect(bodies).toEqual([])
    for (const name of tools.slice(2)) expect(group.textContent).toContain(name)
    expect(container.querySelector('[role="alert"]')).toBeNull()
    await click('Approve')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50)
    })
    expect(group.querySelectorAll('li')).toHaveLength(3)
  } finally {
    vi.useRealTimers()
  }
})

test('an approval to edit questions lists them instead of JSON', async () => {
  history = [
    question,
    reply(opus, [
      {
        type: 'tool-update_form_drafts',
        toolCallId: 'drafts',
        input: {
          formId: 'form',
          version: 3,
          drafts: [
            {
              id: 'q1',
              kind: 'multiple_choice',
              title: '<p>What is 1/2 + 1/4?</p>',
              validations: { required: true },
              properties: { choices: [{ id: 'a', label: '3/4' }] }
            }
          ],
          logics: [{ fieldId: 'q1', payloads: [] }]
        },
        state: 'approval-requested',
        approval: { id: 'drafts', requestReason: 'Project / Quiz' }
      }
    ])
  ] as UIMessage[]
  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(button('Approve')).toBeTruthy())
  const group = container.querySelector('[role="group"]')!
  expect(group.textContent).toContain('What is 1/2 + 1/4?')
  expect(group.textContent).toContain('3/4')
  expect(group.textContent).toContain('Required')
  expect(group.textContent).toContain('Logic · 1')
  expect(group.textContent).not.toContain('"kind"')
  expect(group.textContent).not.toContain('version')
})

test('an approval to edit questions only shows changed questions when previous drafts are known', async () => {
  history = [
    question,
    reply(opus, [
      {
        type: 'tool-get_form',
        toolCallId: 'read',
        input: { formId: 'form' },
        state: 'output-available',
        output: {
          id: 'form',
          drafts: [
            {
              id: 'q1',
              kind: 'multiple_choice',
              title: ['Unchanged question'],
              validations: { required: true },
              properties: { choices: [{ id: 'a', label: 'Yes' }] }
            },
            {
              id: 'q2',
              kind: 'multiple_choice',
              title: ['Fill in the blank'],
              validations: { required: true },
              properties: { choices: [{ id: 'b', label: 'Option' }] }
            },
            {
              id: 'q3',
              kind: 'short_text',
              title: ['Deleted question'],
              validations: { required: false }
            }
          ]
        }
      },
      {
        type: 'tool-update_form_drafts',
        toolCallId: 'edit',
        input: {
          formId: 'form',
          version: 3,
          drafts: [
            {
              id: 'q1',
              kind: 'multiple_choice',
              title: 'Unchanged question',
              validations: { required: true },
              properties: { choices: [{ id: 'a', label: 'Yes' }] }
            },
            {
              id: 'q2',
              kind: 'short_text',
              title: 'Fill in the blank',
              validations: { required: true }
            },
            {
              id: 'q4',
              kind: 'number',
              title: 'Added question'
            }
          ]
        },
        state: 'approval-requested',
        approval: { id: 'edit', requestReason: 'Project / Quiz' }
      }
    ])
  ] as UIMessage[]

  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(button('Approve')).toBeTruthy())
  const group = container.querySelector('[role="group"]')!.textContent!
  expect(group).not.toContain('Unchanged question')
  expect(group).toContain('Fill in the blank')
  expect(group).toContain('Edited · Multiple choice → Short text · Required')
  expect(group).toContain('Added question')
  expect(group).toContain('Added · Number')
  expect(group).toContain('Deleted question')
  expect(group).toContain('Removed · Short text')
})

test('an approval that only updates logics hides unchanged questions', async () => {
  const existing = [
    {
      id: 'q1',
      kind: 'multiple_choice',
      title: ['Unchanged question'],
      properties: { choices: [{ id: 'a', label: 'Yes' }] }
    }
  ]
  history = [
    question,
    reply(opus, [
      {
        type: 'tool-get_form',
        toolCallId: 'read',
        input: { formId: 'form' },
        state: 'output-available',
        output: { id: 'form', drafts: existing }
      },
      {
        type: 'tool-update_form_drafts',
        toolCallId: 'edit',
        input: {
          formId: 'form',
          version: 3,
          drafts: [
            {
              id: 'q1',
              kind: 'multiple_choice',
              title: 'Unchanged question',
              properties: { choices: [{ id: 'a', label: 'Yes' }] }
            }
          ],
          logics: [{ fieldId: 'q1', payloads: [] }]
        },
        state: 'approval-requested',
        approval: { id: 'edit', requestReason: 'Project / Quiz' }
      }
    ])
  ] as UIMessage[]

  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(button('Approve')).toBeTruthy())
  const group = container.querySelector('[role="group"]')!.textContent!
  expect(group).not.toContain('Unchanged question')
  expect(group).toContain('Logic · 1')
})

test('an interrupted approval shows an uncertain outcome without execution controls', async () => {
  history = [
    question,
    reply(opus, [
      {
        type: 'tool-invite_members',
        toolCallId: 'invite',
        input: {},
        state: 'approval-responded',
        approval: { id: 'a', approved: true }
      },
      { type: 'text', text: 'Checking.' }
    ])
  ] as UIMessage[]
  await open('/workspace/workspace/agent/chat')
  await waitFor(() =>
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      i18n.t('aiErrors.outcomeUnknown')
    )
  )
  expect(button('Retry')).toBeUndefined()
  expect(button('Approve')).toBeUndefined()
  expect(button('Decline')).toBeUndefined()
  expect(bodies).toEqual([])
})

test('a change nobody answered counts as declined once the chat moves on', async () => {
  history = [
    { id: '1', role: 'user', parts: [{ type: 'text', text: 'Remove it' }] },
    {
      id: '2',
      role: 'assistant',
      parts: [
        {
          type: 'tool-trash_form',
          toolCallId: 'call',
          state: 'approval-requested',
          input: { formId: 'f1' },
          approval: { id: 'approval' }
        }
      ]
    },
    { id: '3', role: 'user', parts: [{ type: 'text', text: 'Never mind' }] }
  ]

  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(container.textContent).toContain('Never mind'))
  expect(button('Approve')).toBeUndefined()
  await click('Steps')
  expect(container.textContent).toContain('Move a form to trash · Declined')
})

test('a reply never loads images or HTML', async () => {
  const markdown =
    '![secret](https://evil.example/a.png?d=1) <img src="https://evil.example/b.png"> [a](javascript:alert(1)) [form](https://example.com)'
  history = [{ id: '1', role: 'assistant', parts: [{ type: 'text', text: markdown }] }]

  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(container.textContent).toContain('secret'))
  expect(container.querySelector('img')).toBeNull()
  const links = Array.from(container.querySelectorAll('[role="log"] a'))
  expect(links.map(a => a.getAttribute('href'))).toEqual(['', 'https://example.com'])
  expect(links[1].getAttribute('rel')).toBe('noopener noreferrer')
})

test('a message that failed can be sent again', async () => {
  replies = [
    new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 }),
    [{ type: 'error', errorText: 'The AI provider returned an error' }],
    text('Three forms are open.')
  ]

  await open('/workspace/workspace/agent/chat')
  await waitFor(() => expect(container.querySelector('textarea')).toBeTruthy())
  await type('Which forms are open?')
  await waitFor(() =>
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Too many requests')
  )
  await click('Retry')
  await waitFor(() =>
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('AI provider')
  )
  await click('Retry')
  await waitFor(() => expect(container.textContent).toContain('Three forms are open.'))

  expect(bodies).toEqual(Array(3).fill({ text: 'Which forms are open?' }))
  expect(container.querySelector('[role="log"]')!.textContent!.split('Which forms')).toHaveLength(2)
})

test('durations are short and in the language of the dashboard', () => {
  expect(formatDuration(200, 'en')).toBe('1s')
  expect(formatDuration(125_000, 'en')).toBe('2m 5s')
  expect(formatDuration(60_000, 'de-x-informal')).toBe('1 Min.')
})
