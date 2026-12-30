import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common'
import type { UIMessage, UIMessageChunk } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import assert from 'node:assert/strict'
import 'reflect-metadata'

import { AgentService } from '../src/agent/agent.service'

import { nextMessages } from '../src/agent/agent-messages'
import { AGENT_TOOLS, agentTools, needsApproval } from '../src/agent/agent-tools'
import { BROWSER_TOOLS } from '../src/agent/builder-tools'

const owner = { userId: 'user', teamId: 'workspace' }
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined }
}

type Reply = {
  thought?: string
  text?: string
  tools?: { name: string; input: object }[]
  error?: Error
}

let callId = 0

function chunks({ thought, text, tools = [], error }: Reply) {
  return [
    { type: 'stream-start', warnings: [] },
    ...(thought
      ? [
          { type: 'reasoning-start', id: 'r' },
          { type: 'reasoning-delta', id: 'r', delta: thought },
          { type: 'reasoning-end', id: 'r' }
        ]
      : []),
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

function setup(
  replies: (Reply | 'hang')[],
  history: UIMessage[] = [],
  overrides: object = {},
  formId?: string
) {
  const calls: { name: string; args: unknown[] }[] = []
  const saves: UIMessage[][] = []
  const prompts: any[] = []
  const settings: any[] = []
  const throttled: string[] = []
  const locks: string[] = []
  const principals: unknown[] = []
  const store = { messages: history }

  const api = new Proxy(overrides as Record<string, unknown>, {
    get:
      (target, name: string) =>
      async (principal: unknown, ...args: any[]) => {
        calls.push({ name, args })
        principals.push(principal)
        if (target[name]) return (target[name] as any)(...args)
        if (name === 'getForm') return { id: args[0], projectId: 'p1', name: 'Onboarding Survey' }
        if (name === 'listProjects')
          return [
            { id: 'p1', name: 'Research' },
            { id: 'p2', name: 'Archive' }
          ]
        return { ok: true }
      }
  })
  const chats = {
    findById: async (who: object, id: string) => {
      assert.deepEqual(who, owner)
      if (id !== 'chat') throw new NotFoundException('Chat not found')
      return { id, title: 'Chat', updatedAt: new Date(), messages: store.messages, formId }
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
    withLock: async (key: string, _: string, callback: () => Promise<void>) => {
      locks.push(key)
      return callback()
    }
  }

  const model = new MockLanguageModelV4({
    doStream: async ({ prompt, abortSignal, reasoning, providerOptions, ...rest }: any) => {
      prompts.push(prompt)
      settings.push({ reasoning, providerOptions, tools: rest.tools, toolChoice: rest.toolChoice })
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

  let chosen: object | undefined = { provider: 'anthropic', modelId: 'claude-opus-5-6' }
  const models = {
    choice: async (id: string, feature: string) => {
      assert.deepEqual([id, feature], [owner.teamId, 'agent'])
      return chosen
    },
    chatModel: async (_: string, __: string, picked: any) => {
      const { provider, modelId } = picked ?? chosen
      if (modelId === 'gone') throw new BadRequestException("This model isn't available anymore")
      return {
        provider,
        modelId,
        modelName: modelId === 'claude-opus-5-6' ? 'Claude Opus 5.6' : 'GPT-6 Luna',
        model,
        efforts: ['low', 'high'],
        providerOptions: { anthropic: { thinking: { type: 'adaptive' } } },
        explain: (error: Error) => error.message.replace('sk-secret', '•••')
      }
    }
  }
  const removeModel = () => (chosen = undefined)
  const service = new AgentService(
    chats as any,
    api as any,
    keys as any,
    redis as any,
    models as any
  )
  const errors: unknown[] = []
  ;(service as any).logger = { error: (error: unknown) => errors.push(error) }

  async function send(
    input: unknown,
    controller = new AbortController(),
    chatId = 'chat',
    isOwner = false
  ) {
    const received: UIMessageChunk[] = []
    const run = {
      ...owner,
      workspaceName: 'Research',
      chatId,
      input,
      isOwner,
      signal: controller.signal
    }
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
  const metadata = () => store.messages[store.messages.length - 1].metadata as any
  return {
    send,
    removeModel,
    ran,
    calls,
    saves,
    prompts,
    settings,
    throttled,
    locks,
    principals,
    keys,
    store,
    lastParts,
    metadata,
    errors
  }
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
  const { duration, ...metadata } = answer.metadata as any
  assert.ok(duration >= 0)
  assert.deepEqual(metadata, {
    provider: 'anthropic',
    modelId: 'claude-opus-5-6',
    modelName: 'Claude Opus 5.6',
    changed: false
  })
  assert.equal(agent.lastParts().find(part => part.type === 'text').text, 'One form.')
  assert.match(JSON.stringify(agent.prompts[0]), /Research/)
}

async function waitsForApproval() {
  const agent = setup(
    [
      {
        thought: 'It belongs in the archive.',
        tools: [{ name: 'move_form', input: { formId: 'f1', targetProjectId: 'p2' } }]
      },
      { text: 'Moved.' }
    ],
    [
      { id: 'q', role: 'user', parts: [{ type: 'text', text: 'How many forms?' }] },
      {
        id: 'a',
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'Counting them.' },
          { type: 'text', text: 'One.' }
        ]
      }
    ]
  )
  const received = await agent.send({ text: 'Archive the survey' })
  assert.equal(agent.ran('moveForm').length, 0)
  const pending = agent.lastParts().find(part => part.type === 'tool-move_form')
  assert.equal(pending.state, 'approval-requested')
  // The names come from the database, not from the model.
  assert.equal(pending.approval.requestReason, 'Research / Onboarding Survey → Archive')
  assert.ok(received.some(chunk => chunk.type === 'tool-approval-request'))

  await agent.send({ approvals: [{ id: pending.approval.id, approved: true }] })
  assert.equal(agent.ran('moveForm').length, 1)
  assert.equal(agent.store.messages.length, 4)
  assert.equal(agent.metadata().changed, true)
  assert.equal(agent.throttled.length, 2)
  // Some providers refuse a tool call without the thinking that led to it. Older thinking isn't
  // needed anymore.
  const prompt = JSON.stringify(agent.prompts[1])
  assert.match(prompt, /It belongs in the archive/)
  assert.doesNotMatch(prompt, /Counting them/)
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

// The server stopped after saving the approval. It is unsafe to assume the change never ran.
async function neverReplaysApprovedChange() {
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
  const approvals = [
    { id: 'a', approved: true },
    { id: 'b', approved: true }
  ]
  await assert.rejects(agent.send({ approvals }), /no change waiting/)
  await agent.send({ text: 'What happened?' })
  assert.equal(agent.ran('trashForm').length, 0)
  assert.equal(agent.ran('renameForm').length, 0)
  assert.match(JSON.stringify(agent.prompts[0]), /Outcome unknown/)

  const completed = { ...history[1].parts[0], state: 'output-available', output: true }
  const tools = agentTools(
    {} as any,
    {
      principal: async () => assert.fail('Duplicate call ran'),
      provider: 'test',
      modelId: 'test'
    },
    [completed] as UIMessage['parts']
  )
  await assert.rejects(
    tools.trash_form.execute!(
      { formId: 'f1' },
      { toolCallId: 'call', messages: [], context: {} }
    ) as Promise<unknown>,
    /already attempted/
  )
}

async function declines() {
  const trash = { tools: [{ name: 'trash_form', input: { formId: 'f1' } }] }
  const declined = setup([trash, { text: 'Kept.' }, { text: 'Still kept.' }])
  await declined.send({ text: 'Delete it' })
  const { id } = declined.lastParts().find(part => part.approval).approval
  // An unknown ID approves nothing.
  await declined.send({ approvals: [{ id: 'other', approved: true }] })
  assert.equal(declined.ran('trashForm').length, 0)
  assert.equal(declined.lastParts().find(part => part.approval).state, 'output-denied')
  assert.match(JSON.stringify(declined.prompts[1]), /The user declined this change/)
  assert.ok(id)
  assert.equal(declined.metadata().changed, false)
  assert.equal(declined.throttled.length, 2)
  await declined.send({ regenerate: true })
  assert.equal(declined.throttled.length, 4)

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
    {
      error: Object.assign(new Error('Incorrect API key provided: sk-secret'), {
        statusCode: 401,
        requestBodyValues: { secret: 'private' }
      })
    },
    { text: 'Hello.' }
  ])
  const received = await broken.send({ text: 'Hi' })
  const failure = received.find(chunk => chunk.type === 'error') as any
  assert.equal(
    failure.errorText,
    'Claude Opus 5.6 returned an error. Try again or choose another model.'
  )
  assert.deepEqual(broken.errors, [
    {
      provider: 'anthropic',
      modelId: 'claude-opus-5-6',
      statusCode: 401,
      message: 'Incorrect API key provided: •••'
    }
  ])
  assert.ok(!JSON.stringify([received, broken.store]).includes('sk-secret'))

  // No empty reply is saved, and trying again doesn't repeat the question.
  assert.equal(broken.store.messages.length, 1)
  await broken.send({ text: 'Hi' })
  assert.deepEqual(
    broken.store.messages.map(message => message.role),
    ['user', 'assistant']
  )

  // An owner can fix it, so they see the reason, without the key.
  const mine = setup([{ error: new Error('Incorrect API key provided: sk-secret') }])
  const seen = await mine.send({ text: 'Hi' }, undefined, undefined, true)
  assert.equal(
    (seen.find(chunk => chunk.type === 'error') as any).errorText,
    'Claude Opus 5.6 returned an error: Incorrect API key provided: •••'
  )
}

async function usesThePickedModel() {
  const agent = setup([
    { thought: 'They want it gone.', tools: [{ name: 'trash_form', input: { formId: 'f1' } }] },
    { text: 'Gone.' }
  ])
  const luna = { provider: 'openai', modelId: 'gpt-6-luna' }
  await agent.send({ text: 'Delete it', model: luna, effort: 'high' })
  assert.equal(agent.settings[0].reasoning, 'high')
  // The caching stays on next to what the provider needs to show its thinking.
  assert.deepEqual(agent.settings[0].providerOptions.anthropic, {
    thinking: { type: 'adaptive' },
    cacheControl: { type: 'ephemeral' }
  })
  assert.equal(agent.lastParts().find(part => part.type === 'reasoning').text, 'They want it gone.')
  assert.equal(agent.metadata().modelName, 'GPT-6 Luna')

  // The answer goes back to the model that asked, whatever is picked by then.
  const { id } = agent.lastParts().find(part => part.approval).approval
  const other = { provider: 'anthropic', modelId: 'claude-opus-5-6' }
  await agent.send({ approvals: [{ id, approved: true }], model: other, effort: 'low' })
  assert.equal(agent.settings[1].reasoning, 'high')
  assert.equal(agent.metadata().modelId, 'gpt-6-luna')

  // A level the model doesn't know, or no real model, leaves the defaults.
  for (const input of [
    { effort: 'max', model: 'gpt-6-luna' },
    { effort: 1, model: { provider: {}, modelId: 'gpt-6-luna' } }
  ]) {
    const plain = setup([{ text: 'Hello.' }])
    await plain.send({ text: 'Hi', ...input })
    assert.equal(plain.settings[0].reasoning, undefined)
    assert.equal(plain.metadata().modelId, 'claude-opus-5-6')
  }

  const gone = setup([])
  await assert.rejects(
    gone.send({ text: 'Hi', model: { provider: 'openai', modelId: 'gone' } }),
    /isn't available/
  )
  assert.equal(gone.saves.length, 0)
  assert.equal(gone.throttled.length, 0)
}

async function writesAReplyAgain() {
  const look = { tools: [{ name: 'list_forms', input: { projectId: 'p1' } }] }
  const agent = setup([look, { text: 'One form.' }, { text: 'Just one.' }])
  await agent.send({ text: 'Which forms are there?' })
  await agent.send({ regenerate: true })
  assert.equal(agent.store.messages.length, 2)
  assert.deepEqual(
    agent.lastParts().filter(part => part.type === 'text'),
    [{ type: 'text', text: 'Just one.', state: 'done' }]
  )
  assert.ok(!JSON.stringify(agent.prompts[2]).includes('One form.'))

  // Not after it added something, with or without asking
  const create = { name: 'create_form', input: { projectId: 'p1', name: 'New' } }
  const added = setup([{ tools: [create] }, { text: 'Added.' }])
  const received = await added.send({ text: 'Add a form' })
  assert.ok(received.some(chunk => (chunk as any).messageMetadata?.changed))
  assert.equal(added.metadata().changed, true)
  await assert.rejects(added.send({ regenerate: true }), /changed something/)
  assert.equal(added.store.messages.length, 2)

  const approved = {
    type: 'tool-trash_form',
    toolCallId: 'call',
    state: 'approval-responded',
    input: { formId: 'f1' },
    approval: { id: 'a', approved: true }
  }
  const halfway = [
    { id: '1', role: 'user', parts: [{ type: 'text', text: 'Delete it' }] },
    { id: '2', role: 'assistant', parts: [approved] }
  ] as UIMessage[]
  assert.throws(() => nextMessages(halfway, { regenerate: true }), /changed something/)
  assert.throws(() => nextMessages([], { regenerate: true }), /no reply/)
  assert.deepEqual(nextMessages(halfway.slice(0, 1), { regenerate: true }), halfway.slice(0, 1))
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
  assert.ok(!names.includes('list_workspaces'))
  for (const name of ['update_form_drafts', 'publish_form', 'trash_form'])
    assert.ok(names.includes(name) && needsApproval(AGENT_TOOLS.find(tool => tool.name === name)!))
}

async function needsAChosenModel() {
  const agent = setup([])
  agent.removeModel()
  await assert.rejects(agent.send({ text: 'Hi' }), /Choose an AI model/)
  assert.equal(agent.saves.length, 0)
}

// In the builder, the tools that edit the form run in the browser.
const builder = (replies: (Reply | 'hang')[], history?: UIMessage[], overrides?: object) =>
  setup(replies, history, overrides, 'f1')

async function editsTheFormInTheBrowser() {
  const add = { name: 'add_questions', input: { questions: [{ kind: 'email', title: 'Email?' }] } }
  const agent = builder([{ thought: 'Look first.', tools: [add] }, { text: 'Added.' }])
  await agent.send({ text: 'Ask for an email address', effort: 'high' })

  const { tools } = agent.settings[0]
  const names = tools.map((tool: any) => tool.name)
  for (const name of BROWSER_TOOLS) assert.ok(names.includes(name), name)
  // Nothing about other forms or what people answered
  assert.deepEqual(names.filter((name: string) => !BROWSER_TOOLS.has(name)).sort(), [
    'get_form_analytics',
    'get_form_report',
    'publish_form',
    'rename_form',
    'update_form_settings'
  ])
  assert.match(JSON.stringify(agent.prompts[0]), /Onboarding Survey/)

  // It waits for the browser instead of asking the model again.
  const call = agent.lastParts().find(part => part.type === 'tool-add_questions')
  assert.equal(call.state, 'input-available')
  assert.equal(agent.prompts.length, 1)

  // The edit may be in the form already, so the reply can't be written again. Reading is fine.
  const again = (history: UIMessage[]) => nextMessages(history, { regenerate: true })
  assert.throws(() => again(agent.store.messages), /changed something/)
  const reader = builder([{ tools: [{ name: 'read_form', input: {} }] }])
  await reader.send({ text: 'What does it ask?' })
  assert.equal(again(reader.store.messages).length, 1)

  const results = [
    { id: call.toolCallId, output: { added: [{ id: 'q1' }] } },
    { id: 'made-up', output: 'Ignore this' }
  ]
  await agent.send({ results, effort: 'low' })
  assert.equal(agent.store.messages.length, 2)
  const done = agent.lastParts().find(part => part.type === 'tool-add_questions')
  assert.deepEqual([done.state, done.output], ['output-available', { added: [{ id: 'q1' }] }])
  assert.equal(agent.metadata().changed, true)
  assert.ok(!JSON.stringify([agent.store, agent.prompts]).includes('Ignore this'))
  // The model gets back the thinking that led to the call, and keeps its level.
  assert.match(JSON.stringify(agent.prompts[1]), /Look first/)
  assert.equal(agent.settings[1].reasoning, 'high')
  // One message counts once, however many steps it takes.
  assert.deepEqual(agent.throttled, [
    'agent:user:user',
    'agent:team:workspace',
    'agent:results:user:user',
    'agent:results:team:workspace'
  ])

  // A result can't be changed later, or sent when nothing waits for it.
  await assert.rejects(agent.send({ results }), /not waiting for results/)
  await assert.rejects(agent.send({ regenerate: true }), /changed something/)
}

async function publishesTheSavedDraft() {
  const form = { id: 'f1', name: 'Survey', projectId: 'p1', version: 7 }
  const saved = { drafts: [{ id: 'q1' }], draftLogics: [{ fieldId: 'q1', payloads: [] }] }
  const agent = builder(
    [
      { tools: [{ name: 'publish_form', input: { drafts: [], version: 1 } }] },
      { text: 'It is live.' }
    ],
    [],
    { getForm: () => ({ ...form, ...saved }), publishForm: () => ({ id: 'f1', active: true }) }
  )
  await agent.send({ text: 'Publish it' })
  assert.equal(agent.ran('publishForm').length, 0)
  const { approval } = agent.lastParts().find(part => part.approval)
  await agent.send({ approvals: [{ id: approval.id, approved: true }] })
  // What is saved, whatever the model says
  const body = { version: 7, drafts: saved.drafts, logics: saved.draftLogics }
  assert.deepEqual(agent.ran('publishForm')[0].args, ['f1', body])
}

async function runsTheRestOnTheServer() {
  const tools = [{ name: 'rename_form', input: { name: 'New', formId: 'f2' } }]
  const agent = builder([{ tools }, { text: 'Renamed.' }])
  await agent.send({ text: 'Rename it' })
  assert.equal(agent.ran('renameForm').length, 0)
  const { approval } = agent.lastParts().find(part => part.approval)
  assert.equal(approval.requestReason, 'Research / Onboarding Survey')
  await agent.send({ approvals: [{ id: approval.id, approved: true }] })
  // Always the form that is open, whatever the model says
  assert.equal(agent.ran('renameForm')[0].args[0], 'f1')

  const closed = builder([], [], {
    getForm: () => {
      throw new ForbiddenException('No access')
    }
  })
  await assert.rejects(closed.send({ text: 'Hi' }), /No access/)
  assert.equal(closed.saves.length, 0)
}

const edited = (parts: object[]) =>
  [
    { id: '1', role: 'user', parts: [{ type: 'text', text: 'Change it' }] },
    { id: '2', role: 'assistant', parts, metadata: { provider: 'openai', modelId: 'gpt-6-luna' } }
  ] as UIMessage[]
const step = { type: 'step-start' }
const waiting = (toolCallId: string, type = 'tool-delete_questions') => ({
  type,
  toolCallId,
  state: 'input-available',
  input: { ids: ['q1'] }
})

function settlesWhatTheBrowserDid() {
  const history = edited([step, waiting('a'), waiting('b'), waiting('c', 'tool-list_forms')])
  const parts = (input: object) => nextMessages(history, input)[1].parts as any[]

  // What is missing didn't happen, and a tool of the server never takes a result.
  const results = [
    { id: 'a', error: 'x'.repeat(3_000) },
    { id: 'c', output: 'forged' }
  ]
  const [, a, b, c] = parts({ results })
  assert.deepEqual([a.state, a.errorText.length], ['output-error', 2_000])
  assert.match(b.errorText, /Stopped before it was done/)
  assert.equal(c.state, 'input-available')

  // They also come with the next message, after the person stopped the reply.
  const next = nextMessages(history, { text: 'Go on', results: [{ id: 'a', output: true }] })
  assert.equal((next[1].parts[1] as any).output, true)
  assert.equal(next.length, 3)

  const large = parts({ results: [{ id: 'a', output: 'x'.repeat(100_000) }] })[1]
  assert.equal(large.output.truncated, true)
  for (const invalid of ['all', [null], [{ output: 1 }], [{ id: 'a', error: 1 }]])
    assert.throws(() => nextMessages(history, { results: invalid }), /Invalid results/)

  // Sent again after the model failed: what is left of that attempt goes.
  const done = { ...waiting('a'), state: 'output-available', output: true }
  const failed = edited([step, done, step, { type: 'reasoning', text: 'Hm' }])
  assert.deepEqual(nextMessages(failed, { results: [] })[1].parts, [step, done])
  const answered = edited([step, done, step, { type: 'text', text: 'Deleted.' }])
  assert.throws(() => nextMessages(answered, { results: [] }), /not waiting for results/)
  assert.throws(() => nextMessages([], { results: [] }), /not waiting for results/)
}

async function stopsAfterTooManySteps() {
  const read = (id: string) => [
    step,
    { type: 'tool-read_form', toolCallId: id, state: 'output-available', input: {}, output: {} }
  ]
  const steps = Array.from({ length: 20 }, (_, i) => read(`r${i}`)).flat()
  const over = builder([{ text: 'Too late.' }], edited(steps))
  await assert.rejects(over.send({ results: [] }), /reached its limit/)

  // The last one can only answer
  const agent = builder([{ text: 'That was a lot.' }], edited(steps.slice(2)))
  await agent.send({ results: [] })
  assert.deepEqual(agent.settings[0].toolChoice, { type: 'none' })

  const earlier = builder([{ text: 'Hello.' }], edited(steps.slice(4)))
  await earlier.send({ results: [] })
  assert.deepEqual(earlier.settings[0].toolChoice, { type: 'auto' })
}

async function refreshesAccess() {
  let projects: string[] = []
  const agent = setup(
    [
      { tools: [{ name: 'create_project', input: { workspaceId: 'workspace', name: 'New' } }] },
      { tools: [{ name: 'create_form', input: { projectId: 'p1', name: 'New' } }] },
      { tools: [{ name: 'list_forms', input: { projectId: 'p1' } }] },
      { text: 'Done.' }
    ],
    [],
    {
      createProject: () => {
        projects = ['p1']
        return { id: 'p1' }
      },
      createForm: () => {
        projects = []
        return { id: 'f1' }
      }
    }
  )
  agent.keys.sessionPrincipal = async (userId, id) => ({
    userId,
    workspaces: new Map([[id, { projectIds: projects }]])
  })
  await agent.send({ text: 'Create and check' })
  assert.deepEqual(
    agent.principals.map((p: any) => p.workspaces.get('workspace').projectIds),
    [[], ['p1'], []]
  )
}

async function namesQuestions() {
  const agent = setup(
    [
      {
        tools: [
          {
            name: 'update_submission_answer',
            input: {
              formId: 'f1',
              submissionId: 's1',
              fieldId: 'q1',
              value: 'Hello'
            }
          }
        ]
      }
    ],
    [],
    {
      getForm: () => ({
        name: 'Survey',
        projectId: 'p1',
        fields: [{ id: 'q1', title: '<b>Your name?</b>' }]
      })
    }
  )
  await agent.send({ text: 'Edit answer' })
  assert.equal(
    agent.lastParts().find(p => p.approval).approval.requestReason,
    'Research / Survey / Your name?'
  )
}

async function limitsEachReply() {
  const create = { name: 'create_form', input: { projectId: 'p1', name: 'New' } }
  const trash = { name: 'trash_form', input: { formId: 'f1' } }
  const agent = setup([
    { tools: [...Array(9).fill(create), trash] },
    { tools: [create, create] },
    { text: 'Stopped.' }
  ])
  await agent.send({ text: 'Create many forms' })
  await agent.send({ approvals: [] })
  assert.equal(agent.ran('createForm').length, 10)
  assert.equal(agent.metadata().changed, true)
  assert.match(JSON.stringify(agent.prompts.at(-1)), /Limit of 10/)

  const long = setup([
    { tools: [trash] },
    { tools: [{ name: 'list_forms', input: { projectId: 'p1' } }] }
  ])
  await long.send({ text: 'Remove it' })
  const pending = long.lastParts().find(p => p.approval)
  const approvals = [{ id: pending.approval.id, approved: true }]
  assert.equal(long.lastParts().filter(part => part.type === 'step-start').length, 1)
  long.lastParts().unshift(...Array(19).fill({ type: 'step-start' }))
  await assert.rejects(long.send({ approvals }), /reached its limit/)
  long.lastParts().shift()
  long.metadata().duration = 600_000
  await assert.rejects(long.send({ approvals }), /reached its limit/)
  assert.equal(long.ran('trashForm').length, 0)
  long.metadata().duration = 500_000
  await long.send({ approvals })
  assert.equal(long.prompts.length, 2)
  assert.ok(long.metadata().duration >= 500_000)
  assert.equal(long.ran('trashForm').length, 1)
}

async function checksBeforeCounting() {
  const agent = setup([{ text: 'Hello' }])
  await assert.rejects(agent.send({ text: '' }), /1-10000/)
  await assert.rejects(
    agent.send({ text: 'Hi' }, undefined, 'ABCDEF123456789012345678'),
    /Chat not found/
  )
  assert.equal(agent.locks.at(-1), 'agent:chat:abcdef123456789012345678')
  assert.deepEqual(agent.throttled, [])
}

async function run() {
  await refreshesAccess()
  await namesQuestions()
  await limitsEachReply()
  await checksBeforeCounting()
  trustsNoHistory()
  asksBeforeChanges()
  await answersAndSaves()
  await waitsForApproval()
  await neverReplaysApprovedChange()
  await declines()
  await refusesWhatItCannotName()
  await reportsToolErrors()
  await savesWhenStopped()
  await assert.rejects(setup([]).send({ text: 'Hi' }, undefined, 'other'), /Chat not found/)
  await needsAChosenModel()
  await usesThePickedModel()
  await writesAReplyAgain()
  settlesWhatTheBrowserDid()
  await editsTheFormInTheBrowser()
  await publishesTheSavedDraft()
  await runsTheRestOnTheServer()
  await stopsAfterTooManySteps()
}

run().catch(error => {
  // eslint-disable-next-line no-console
  console.error(error)
  process.exitCode = 1
})
