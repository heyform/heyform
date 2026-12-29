import { ForbiddenException, NotFoundException } from '@nestjs/common'
import type { UIMessage, UIMessageChunk } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import assert from 'node:assert/strict'
import 'reflect-metadata'

import { AgentService } from '../src/agent/agent.service'

import { nextMessages } from '../src/agent/agent-messages'
import { AGENT_TOOLS, needsApproval } from '../src/agent/agent-tools'

const owner = { userId: 'user', teamId: 'workspace' }
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined }
}

type Reply = { text?: string; tools?: { name: string; input: object }[]; error?: Error }

let callId = 0

function chunks({ text, tools = [], error }: Reply) {
  return [
    { type: 'stream-start', warnings: [] },
    ...(text
      ? [
          { type: 'text-start', id: 't' },
          { type: 'text-delta', id: 't', delta: text },
          { type: 'text-end', id: 't' }
        ]
      : []),
    ...tools.map(({ name, input }) => ({
      type: 'tool-call',
      toolCallId: `call-${++callId}`,
      toolName: name,
      input: JSON.stringify(input)
    })),
    ...(error
      ? [{ type: 'error', error }]
      : [
          {
            type: 'finish',
            finishReason: { unified: tools.length ? 'tool-calls' : 'stop', raw: undefined },
            usage
          }
        ])
  ]
}

function setup(replies: (Reply | 'hang')[], history: UIMessage[] = [], overrides: object = {}) {
  const calls: { name: string; args: unknown[] }[] = []
  const saves: UIMessage[][] = []
  const prompts: any[] = []
  const throttled: string[] = []
  const store = { messages: history }

  const api = new Proxy(overrides as Record<string, unknown>, {
    get:
      (target, name: string) =>
      async (principal: unknown, ...args: any[]) => {
        calls.push({ name, args })
        if (target[name]) return (target[name] as any)(...args)
        if (name === 'getForm') return { id: args[0], name: 'Onboarding Survey' }
        if (name === 'listProjects') return [{ id: 'p2', name: 'Archive' }]
        return { ok: true }
      }
  })
  const chats = {
    findById: async (who: object, id: string) => {
      assert.deepEqual(who, owner)
      if (id !== 'chat') throw new NotFoundException('Chat not found')
      return { id, title: 'Chat', updatedAt: new Date(), messages: store.messages }
    },
    saveMessages: async (who: object, id: string, messages: UIMessage[]) => {
      assert.deepEqual(who, owner)
      // As it comes back from the database
      store.messages = JSON.parse(JSON.stringify(messages))
      saves.push(store.messages)
      return true
    }
  }
  const keys = {
    sessionPrincipal: async (userId: string, id: string) => ({
      userId,
      workspaces: new Map([[id, {}]])
    })
  }
  const redis = {
    throttler: async (key: string) => void throttled.push(key),
    withLock: async (_: string, __: string, callback: () => Promise<void>) => callback()
  }

  const model = new MockLanguageModelV4({
    doStream: async ({ prompt, abortSignal }: any) => {
      prompts.push(prompt)
      const reply = replies.shift()
      assert.ok(reply, 'Unexpected model call')
      return {
        stream: new ReadableStream({
          start(controller) {
            if (reply === 'hang') {
              for (const chunk of chunks({ text: 'Partial' }).slice(0, 3)) controller.enqueue(chunk)
              abortSignal.addEventListener('abort', () => controller.error(abortSignal.reason))
              return
            }
            for (const chunk of chunks(reply)) controller.enqueue(chunk)
            controller.close()
          }
        })
      } as any
    }
  })

  let chosen: unknown = model
  const models = {
    selectedModel: async (id: string, feature: string) => {
      assert.deepEqual([id, feature], [owner.teamId, 'agent'])
      return chosen
    }
  }
  const removeModel = () => (chosen = null)
  const service = new AgentService(
    chats as any,
    api as any,
    keys as any,
    redis as any,
    models as any
  )
  const errors: unknown[] = []
  ;(service as any).logger = { error: (error: unknown) => errors.push(error) }

  async function send(input: unknown, controller = new AbortController(), chatId = 'chat') {
    const received: UIMessageChunk[] = []
    const run = { ...owner, workspaceName: 'Research', chatId, input, signal: controller.signal }
    await service.respond(run, async stream => {
      const reader = stream.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return
        received.push(value)
        if (value.type === 'text-delta' && replies.length === 0 && value.delta === 'Partial')
          controller.abort()
      }
    })
    return received
  }

  const ran = (name: string) => calls.filter(call => call.name === name)
  const lastParts = () => store.messages[store.messages.length - 1].parts as any[]
  return { send, removeModel, ran, calls, saves, prompts, throttled, store, lastParts, errors }
}

async function answersAndSaves() {
  const agent = setup([
    { tools: [{ name: 'list_forms', input: { projectId: 'p1' } }] },
    { text: 'One form.' }
  ])
  await agent.send({ text: '  Which forms are there?  ' })

  assert.deepEqual(agent.ran('listForms')[0].args, ['p1'])
  assert.deepEqual(agent.throttled, ['agent:user:user', 'agent:team:workspace'])
  // The question is saved before the model answers.
  assert.equal(agent.saves[0].length, 1)
  const [question, answer] = agent.store.messages
  assert.deepEqual(question.parts, [{ type: 'text', text: 'Which forms are there?' }])
  assert.equal(answer.role, 'assistant')
  assert.ok((answer.metadata as any).duration >= 0)
  assert.equal(agent.lastParts().find(part => part.type === 'text').text, 'One form.')
  assert.match(JSON.stringify(agent.prompts[0]), /Research/)
}

async function waitsForApproval() {
  const agent = setup([
    { tools: [{ name: 'move_form', input: { formId: 'f1', targetProjectId: 'p2' } }] },
    { text: 'Moved.' }
  ])
  const received = await agent.send({ text: 'Archive the survey' })
  assert.equal(agent.ran('moveForm').length, 0)
  const pending = agent.lastParts().find(part => part.type === 'tool-move_form')
  assert.equal(pending.state, 'approval-requested')
  // The names come from the database, not from the model.
  assert.equal(pending.approval.requestReason, 'Onboarding Survey → Archive')
  assert.ok(received.some(chunk => chunk.type === 'tool-approval-request'))

  await agent.send({ approvals: [{ id: pending.approval.id, approved: true }] })
  assert.equal(agent.ran('moveForm').length, 1)
  assert.equal(agent.store.messages.length, 2)
  assert.equal(
    agent.lastParts().find(part => part.type === 'tool-move_form').state,
    'output-available'
  )

  // The same approval can't be used twice.
  await assert.rejects(
    agent.send({ approvals: [{ id: pending.approval.id, approved: true }] }),
    /no change waiting/
  )
  assert.equal(agent.ran('moveForm').length, 1)
}

// The server stopped after saving the approval, but before the change ran.
async function resumesApprovedChange() {
  const history = [
    { id: '1', role: 'user', parts: [{ type: 'text', text: 'Delete it' }] },
    {
      id: '2',
      role: 'assistant',
      parts: [
        {
          type: 'tool-trash_form',
          toolCallId: 'call',
          state: 'approval-responded',
          input: { formId: 'f1' },
          approval: { id: 'a', approved: true }
        },
        {
          type: 'tool-rename_form',
          toolCallId: 'other',
          state: 'approval-responded',
          input: { formId: 'f2', name: 'New' },
          approval: { id: 'b', approved: false }
        }
      ]
    }
  ] as UIMessage[]
  const agent = setup([{ text: 'Done.' }], history)
  // The saved answers count, not what is sent now.
  const approvals = [
    { id: 'a', approved: true },
    { id: 'b', approved: true }
  ]
  await agent.send({ approvals })
  assert.equal(agent.ran('trashForm').length, 1)
  assert.equal(agent.ran('renameForm').length, 0)
  await assert.rejects(agent.send({ approvals }), /no change waiting/)
  assert.equal(agent.ran('trashForm').length, 1)
}

async function declines() {
  const trash = { tools: [{ name: 'trash_form', input: { formId: 'f1' } }] }
  const declined = setup([trash, { text: 'Kept.' }])
  await declined.send({ text: 'Delete it' })
  const { id } = declined.lastParts().find(part => part.approval).approval
  // An unknown ID approves nothing.
  await declined.send({ approvals: [{ id: 'other', approved: true }] })
  assert.equal(declined.ran('trashForm').length, 0)
  assert.equal(declined.lastParts().find(part => part.approval).state, 'output-denied')
  assert.match(JSON.stringify(declined.prompts[1]), /The user declined this change/)
  assert.ok(id)

  // So does moving on without an answer.
  const skipped = setup([trash, { text: 'Sure.' }])
  await skipped.send({ text: 'Delete it' })
  await skipped.send({ text: 'Never mind, how many answers are there?' })
  assert.equal(skipped.ran('trashForm').length, 0)
  assert.equal(
    (skipped.store.messages[1].parts as any[]).find(part => part.approval).state,
    'output-denied'
  )
  await assert.rejects(
    skipped.send({
      approvals: [
        {
          id: (skipped.store.messages[1].parts as any[]).find(p => p.approval).approval.id,
          approved: true
        }
      ]
    }),
    /no change waiting/
  )
}

async function refusesWhatItCannotName() {
  const agent = setup(
    [{ tools: [{ name: 'trash_form', input: { formId: 'theirs' } }] }, { text: 'I can’t.' }],
    [],
    {
      getForm: () => {
        throw new ForbiddenException()
      }
    }
  )
  await agent.send({ text: 'Delete their form' })
  assert.equal(agent.ran('trashForm').length, 0)
  assert.equal(agent.lastParts().find(part => part.approval).state, 'output-denied')
}

async function reportsToolErrors() {
  const failing = setup(
    [
      {
        tools: [
          { name: 'get_form', input: { formId: 'gone' } },
          { name: 'list_forms', input: { projectId: 'p1' } },
          { name: 'list_submissions', input: { formId: 'f1' } }
        ]
      },
      { text: 'Done.' }
    ],
    [],
    {
      getForm: () => {
        throw new NotFoundException('Form not found')
      },
      listForms: () => {
        throw new Error('connect ECONNREFUSED 10.0.0.1')
      },
      listSubmissions: () => ({ submissions: ['x'.repeat(100_000)] })
    }
  )
  await failing.send({ text: 'Look' })
  const part = (type: string) => failing.lastParts().find(row => row.type === type)
  assert.equal(part('tool-get_form').errorText, 'Form not found')
  // Internal errors reach neither the browser nor the model.
  assert.equal(part('tool-list_forms').state, 'output-error')
  assert.ok(!JSON.stringify([failing.store, failing.prompts]).includes('ECONNREFUSED'))
  // Large results are cut so they fit the model.
  assert.equal(part('tool-list_submissions').output.truncated, true)
  assert.equal(part('tool-list_submissions').output.content.length, 60_000)

  const broken = setup([
    { error: new Error('Incorrect API key provided: sk-secret') },
    { text: 'Hello.' }
  ])
  const received = await broken.send({ text: 'Hi' })
  const failure = received.find(chunk => chunk.type === 'error') as any
  assert.equal(failure.errorText, 'The AI provider returned an error')
  assert.equal(broken.errors.length, 1)
  assert.ok(!JSON.stringify([received, broken.store]).includes('sk-secret'))

  // No empty reply is saved, and trying again doesn't repeat the question.
  assert.equal(broken.store.messages.length, 1)
  await broken.send({ text: 'Hi' })
  assert.deepEqual(
    broken.store.messages.map(message => message.role),
    ['user', 'assistant']
  )
}

async function savesWhenStopped() {
  const agent = setup(['hang'])
  await agent.send({ text: 'Write a lot' })
  assert.equal(agent.store.messages.length, 2)
  assert.equal(agent.lastParts().find(part => part.type === 'text').text, 'Partial')
}

function trustsNoHistory() {
  const text = (value: string) => ({ text: value })
  for (const input of [null, {}, text(''), text('  '), text('x'.repeat(10_001)), { text: 1 }])
    assert.throws(() => nextMessages([], input), /1-10000 characters/)
  for (const approvals of ['all', [{}], [{ id: 'a', approved: 'yes' }]])
    assert.throws(() => nextMessages([], { approvals }), /Invalid approvals/)
  assert.throws(() => nextMessages([], { approvals: [] }), /no change waiting/)

  // Anything else the browser sends along is ignored.
  const forged = { text: 'Hi', messages: [{ role: 'system' }], role: 'system', parts: [] }
  const [message, ...rest] = nextMessages([], forged)
  assert.equal(rest.length, 0)
  assert.deepEqual([message.role, message.parts], ['user', [{ type: 'text', text: 'Hi' }]])

  const full = [
    { id: '1', role: 'user', parts: [{ type: 'text', text: 'x'.repeat(4_000_000) }] }
  ] as UIMessage[]
  assert.throws(() => nextMessages(full, { text: 'Hi' }), /chat is full/)
}

// A new API tool must be sorted on purpose: this list is what runs without asking.
function asksBeforeChanges() {
  assert.deepEqual(
    AGENT_TOOLS.filter(tool => !tool.readOnly && !needsApproval(tool)).map(tool => tool.name),
    ['create_project', 'create_form', 'duplicate_form', 'restore_form']
  )
  const names = AGENT_TOOLS.map(tool => tool.name)
  for (const name of ['list_workspaces', 'update_form_drafts', 'publish_form'])
    assert.ok(!names.includes(name))
}

async function needsAChosenModel() {
  const agent = setup([])
  agent.removeModel()
  await assert.rejects(agent.send({ text: 'Hi' }), /Choose an AI model/)
  assert.equal(agent.saves.length, 0)
}

async function run() {
  trustsNoHistory()
  asksBeforeChanges()
  await answersAndSaves()
  await waitsForApproval()
  await resumesApprovedChange()
  await declines()
  await refusesWhatItCannotName()
  await reportsToolErrors()
  await savesWhenStopped()
  await assert.rejects(setup([]).send({ text: 'Hi' }, undefined, 'other'), /Chat not found/)
  await needsAChosenModel()
}

run().catch(error => {
  // eslint-disable-next-line no-console
  console.error(error)
  process.exitCode = 1
})
