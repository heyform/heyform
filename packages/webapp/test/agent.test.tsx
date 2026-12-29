// @vitest-environment jsdom
import type { UIMessage, UIMessageChunk } from 'ai'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AgentService } from '../src/services'

import i18n from '../src/i18n'
import Agent from '../src/pages/workspace/Agent'
import { formatDuration } from '../src/pages/workspace/Agent/chat'
import { useWorkspaceStore } from '../src/store'
import type { WorkspaceType } from '../src/types'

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

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  await i18n.changeLanguage('en')
  history = []
  bodies = []
  replies = []

  const chat = { id: 'chat', title: 'Open forms', updatedAt: new Date().toISOString() }
  vi.spyOn(AgentService, 'model').mockResolvedValue({
    modelId: 'gpt-6-luna',
    modelName: 'GPT-6 Luna'
  })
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

const Settings = () => <>Settings of the workspace {useLocation().hash}</>

async function open(path: string) {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/workspace/:workspaceId/agent/:chatId?" element={<Agent />} />
          <Route path="/workspace/:workspaceId/settings" element={<Settings />} />
        </Routes>
      </MemoryRouter>
    )
  )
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
  expect(container.textContent).toBe('Settings of the workspace #ai-models')
})

test('shows which model answers, and owners can go and change it', async () => {
  const isOwner = (value: boolean) =>
    useWorkspaceStore.setState({ workspace: { id: 'workspace', isOwner: value } as WorkspaceType })

  isOwner(false)
  await open('/workspace/workspace/agent')
  expect(container.textContent).toContain('GPT-6 Luna · Your messages')
  expect(container.querySelector('a[href$="#ai-models"]')).toBeNull()

  await act(async () => isOwner(true))
  const link = container.querySelector<HTMLAnchorElement>('a[href$="#ai-models"]')!
  expect(link.textContent).toBe('GPT-6 Luna')
  await act(async () => link.click())
  expect(container.textContent).toBe('Settings of the workspace #ai-models')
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
