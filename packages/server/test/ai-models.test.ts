import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import 'reflect-metadata'

import type {
  AIModelChoice,
  AIProviderRecord
} from '../src/repository/ai-provider/ai-provider.repository'

process.env.FORM_ENCRYPTION_KEY = 'form-key'
delete process.env.INTEGRATION_ENCRYPTION_KEY
delete process.env.INTEGRATION_ENCRYPTION_KEY_PREVIOUS
delete process.env.ALLOW_PRIVATE_OUTBOUND
// The AI SDK reads this one by itself. A workspace's key must never go there.
process.env.OPENAI_BASE_URL = 'https://server.example/v1'

const environments = require('@environments')
const { AISettingsResolver } = require('../src/resolver/team/ai-settings.resolver')
const { AIModelService } = require('../src/service/ai-model.service')
const { modelNameFromId } = require('../src/service/ai-model-name')
const { AI_PROVIDERS, openAIEfforts } = require('../src/service/ai-providers')
const { IntegrationSecrets } = require('../src/service/integration-secrets')

const KEY = 'sk-secret-key'
const realFetch = globalThis.fetch

interface Sent {
  url: string
  headers: Headers
  body: any
}

// Answers every request to a provider with what the callback returns
function mockFetch(answer: (sent: Sent) => [status: number, body: unknown]) {
  const requests: Sent[] = []
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const sent = {
      url: String(input),
      headers: new Headers(init.headers),
      body: init.body ? JSON.parse(init.body) : undefined
    }
    requests.push(sent)
    const [status, body] = answer(sent)
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' }
    })
  }) as typeof fetch
  return requests
}

function setup() {
  const store = new Map<string, AIProviderRecord[]>()
  const chosen = new Map<string, AIModelChoice[]>()
  const rows = (teamId: string) => store.get(teamId) ?? []
  const choices = (teamId: string) => chosen.get(teamId) ?? []
  const service = new AIModelService({
    findAll: async (teamId: string) => structuredClone(rows(teamId)),
    save: async (teamId: string, record: AIProviderRecord) => {
      const others = rows(teamId).filter(row => row.provider !== record.provider)
      store.set(teamId, [...others, record])
    },
    findModels: async (teamId: string) => structuredClone(choices(teamId)),
    selectModel: async (teamId: string, choice: AIModelChoice) => {
      const others = choices(teamId).filter(row => row.feature !== choice.feature)
      chosen.set(teamId, [...others, choice])
    },
    clearModel: async (teamId: string, feature: string) => {
      const kept = choices(teamId).filter(row => row.feature !== feature)
      const removed = kept.length < choices(teamId).length
      chosen.set(teamId, kept)
      return removed
    },
    delete: async (teamId: string, provider: string) => {
      const kept = rows(teamId).filter(row => row.provider !== provider)
      const removed = kept.length < rows(teamId).length
      store.set(teamId, kept)
      chosen.set(
        teamId,
        choices(teamId).filter(row => row.provider !== provider)
      )
      return removed
    }
  } as any)
  return { service, rows, choices }
}

const ids = (models: { id: string }[]) => models.map(model => model.id)
const list = async (provider: string, body: unknown) => {
  const requests = mockFetch(() => [200, body])
  const models = await AI_PROVIDERS.get(provider)!.listModels({ apiKey: KEY })
  return { models, requests }
}

async function testListsOnlyModelsThatCanBeUsed() {
  const openai = await list('openai', {
    data: [
      { id: 'gpt-3.5-turbo', created: 1 },
      { id: 'gpt-4o', created: 2 },
      { id: 'gpt-4o-2024-08-06', created: 3 },
      { id: 'gpt-4o-audio-preview', created: 4 },
      { id: 'o3-2025-04-16', created: 5 },
      { id: 'gpt-6-luna', created: 9 },
      { id: 'gpt-image-2', created: 7 },
      { id: 'gpt-realtime', created: 7 },
      { id: 'text-embedding-3-large', created: 8 },
      { id: 'whisper-1', created: 8 }
    ]
  })
  assert.deepEqual(ids(openai.models), ['gpt-6-luna', 'o3-2025-04-16', 'gpt-4o'])
  assert.equal(openai.requests[0].url, 'https://api.openai.com/v1/models')
  assert.equal(openai.requests[0].headers.get('authorization'), `Bearer ${KEY}`)

  const yes = { supported: true }
  const anthropic = await list('anthropic', {
    data: [
      {
        id: 'claude-opus-5-6',
        display_name: 'Claude Opus 5.6',
        capabilities: {
          effort: { supported: true, high: yes, low: yes, max: yes, medium: yes, xhigh: null },
          thinking: { supported: true, types: { adaptive: yes, enabled: { supported: false } } }
        }
      },
      { id: 'claude-haiku-4-5', display_name: 'Claude Haiku 4.5', capabilities: null }
    ]
  })
  assert.deepEqual(anthropic.models, [
    {
      id: 'claude-opus-5-6',
      name: 'Claude Opus 5.6',
      efforts: ['low', 'medium', 'high', 'max'],
      thoughts: true
    },
    { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', efforts: [], thoughts: false }
  ])
  assert.equal(anthropic.requests[0].headers.get('x-api-key'), KEY)

  const generateContent = { supportedGenerationMethods: ['generateContent'] }
  const google = await list('google', {
    models: [
      {
        name: 'models/gemini-3-pro',
        displayName: 'Gemini 3 Pro',
        thinking: true,
        ...generateContent
      },
      { name: 'models/gemma-4', displayName: 'Gemma 4', ...generateContent },
      { name: 'models/gemini-3-flash-tts', displayName: 'TTS', ...generateContent },
      { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] }
    ]
  })
  assert.deepEqual(google.models, [
    {
      id: 'gemini-3-pro',
      name: 'Gemini 3 Pro',
      efforts: ['low', 'medium', 'high'],
      thoughts: true
    },
    { id: 'gemma-4', name: 'Gemma 4', efforts: [], thoughts: false }
  ])
  assert.equal(google.requests[0].headers.get('x-goog-api-key'), KEY)
  assert.ok(!google.requests[0].url.includes(KEY))

  const capabilities = { completion_chat: true, function_calling: true }
  const mistral = await list('mistral', {
    data: [
      { id: 'mistral-large-2512', aliases: ['mistral-large-latest'], capabilities },
      { id: 'mistral-large-latest', aliases: ['mistral-large-2512'], capabilities },
      { id: 'codestral-2508', aliases: [], capabilities, reasoning_efforts: ['none', 'high'] },
      { id: 'mistral-ocr', capabilities: { ...capabilities, function_calling: false } }
    ]
  })
  assert.deepEqual(mistral.models, [
    { id: 'mistral-large-latest', name: 'Mistral Large (latest)', efforts: [] },
    { id: 'codestral-2508', name: 'Codestral 2508', efforts: ['high'] }
  ])

  const openrouter = await list('openrouter', {
    data: [
      { id: 'a/old', name: 'Old', created: 1, supported_parameters: ['tools'] },
      { id: 'a/new:batch', name: 'New (batch)', created: 2, supported_parameters: ['tools'] },
      { id: 'a/plain', name: 'Plain', created: 3, supported_parameters: ['seed'] },
      {
        id: 'a/new',
        name: 'Maker: New',
        created: 2,
        supported_parameters: ['tools', 'reasoning_effort'],
        reasoning: { supported_efforts: ['max', 'xhigh', 'low', 'minimal'] }
      }
    ]
  })
  assert.deepEqual(openrouter.models, [
    { id: 'a/new', name: 'New', maker: 'Maker', efforts: ['low', 'xhigh', 'max'] },
    { id: 'a/old', name: 'Old', maker: undefined, efforts: [] }
  ])
  // Its list is public, so the key is checked first.
  assert.equal(openrouter.requests[0].url, 'https://openrouter.ai/api/v1/key')
}

function testOpenAIThinkingLevels() {
  for (const [id, levels] of [
    ['gpt-4o', ''],
    ['gpt-5', 'low medium high'],
    ['gpt-5-pro', 'high'],
    ['gpt-5.2-chat-latest', ''],
    ['gpt-5.4-mini', 'low medium high xhigh'],
    ['gpt-5.4-pro', 'medium high xhigh'],
    ['gpt-6.3-astra', 'low medium high xhigh max'],
    ['ft:gpt-6-luna:acme:support:abc', 'low medium high xhigh max'],
    ['o4-mini', 'low medium high'],
    ['chatgpt-4o-latest', '']
  ]) {
    assert.equal(openAIEfforts(id).join(' '), levels, id)
  }
}

async function testAChatCanUseAnotherModel() {
  const { service } = setup()
  const luna = { provider: 'openai', modelId: 'gpt-6-luna' }
  await assert.rejects(service.chatModel('team', 'agent', luna), /Choose an AI model/)

  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-4o' }] }])
  await service.connect('team', 'openai', { apiKey: KEY })
  // Connected, but nothing chosen yet
  await assert.rejects(service.chatModel('team', 'agent', luna), /Choose an AI model/)
  mockFetch(() => [200, answer])
  await service.select('team', 'default', 'openai', 'gpt-4o')

  const requests = mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-4o' }] }])
  const chosen = await service.chatModel('team', 'agent')
  assert.deepEqual([chosen.modelName, chosen.efforts], ['GPT-4o', []])
  const picked = await service.chatModel('team', 'agent', luna)
  assert.deepEqual([picked.modelId, picked.modelName], ['gpt-6-luna', 'GPT-6 Luna'])
  assert.equal(picked.efforts.length, 5)
  assert.equal(picked.explain(new Error(`Bad key ${KEY}`)), 'Bad key •••')
  assert.deepEqual(ids((await service.listRecentModels('team'))[0].models), [
    'gpt-6-luna',
    'gpt-4o'
  ])
  // The list is only read once, but again for a new key.
  assert.equal(requests.length, 1)
  await service.connect('team', 'openai', { apiKey: 'other' })
  await service.listRecentModels('team')
  assert.equal(requests.length, 3)

  for (const other of [
    { provider: 'openai', modelId: '../files' },
    { provider: 'anthropic', modelId: 'gpt-6-luna' },
    { provider: 'constructor', modelId: 'gpt-6-luna' }
  ]) {
    await assert.rejects(service.chatModel('team', 'agent', other), /isn't available anymore/)
  }

  // The chosen one still works while the provider can't list its models.
  const down = setup()
  mockFetch(() => [200, { data: [{ id: 'gpt-4o' }] }])
  await down.service.connect('team', 'openai', { apiKey: KEY })
  mockFetch(() => [200, answer])
  await down.service.select('team', 'default', 'openai', 'gpt-4o')
  mockFetch(() => [500, { error: { message: 'Down' } }])
  assert.equal((await down.service.chatModel('team', 'agent')).modelName, 'GPT-4o')
  await assert.rejects(down.service.chatModel('team', 'agent', luna), /isn't available anymore/)
}

async function testProviderQuirks() {
  const stream = (provider: string, id: string, options: object) =>
    AI_PROVIDERS.get(provider)!
      .model({ apiKey: KEY }, id)
      .doStream({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }], ...options })

  // OpenAI refuses to summarize the thinking for organizations it hasn't verified.
  let requests = mockFetch(({ body }) =>
    body.reasoning?.summary
      ? [400, { error: { message: 'Verify your organization to generate reasoning summaries.' } }]
      : [401, { error: { message: 'Reached' } }]
  )
  const { thoughts } = AI_PROVIDERS.get('openai')!
  const summary = { reasoning: 'high', providerOptions: thoughts }
  await assert.rejects(stream('openai', 'gpt-6-luna', summary), /Reached/)
  assert.deepEqual(
    requests.map(({ body }) => [body.reasoning, body.store]),
    [
      [{ effort: 'high', summary: 'auto' }, false],
      [{ effort: 'high' }, false]
    ]
  )
  // Any other refusal is final.
  requests = mockFetch(() => [400, { error: { message: 'Unknown model' } }])
  await assert.rejects(stream('openai', 'gpt-6-luna', summary), /Unknown model/)
  assert.equal(requests.length, 1)

  // Tool calls another provider's model made earlier in the chat
  const call = { toolCallId: 'functions.list_forms:0', toolName: 'list_forms' }
  const prompt = [
    { role: 'user', content: [{ type: 'text', text: 'Hi' }] },
    { role: 'assistant', content: [{ type: 'tool-call', ...call, input: {} }] },
    {
      role: 'tool',
      content: [{ type: 'tool-result', ...call, output: { type: 'text', value: 'None' } }]
    }
  ]
  requests = mockFetch(() => [400, { error: { message: 'Stop' } }])
  for (const [provider, id] of [
    ['anthropic', 'claude-opus-5-6'],
    ['mistral', 'mistral-large-latest']
  ]) {
    await assert.rejects(stream(provider, id, { prompt }))
  }
  const [anthropic, mistral] = requests.map(({ body }) => JSON.stringify(body.messages))
  for (const sent of [anthropic, mistral]) {
    const [first, second] = sent.match(/"[a-f0-9]{9}"/g)!
    assert.equal(first, second)
    assert.ok(!sent.includes(call.toolCallId))
  }
}

function testNamesFromIds() {
  for (const [id, name] of [
    ['gpt-6.2-sol', 'GPT-6.2 Sol'],
    ['gpt-4o-mini-2024-07-18', 'GPT-4o Mini (2024-07-18)'],
    ['chatgpt-4o-latest', 'ChatGPT-4o (latest)'],
    ['o3-pro', 'o3-pro'],
    ['ft:gpt-4o-mini:acme:support:abc', 'GPT-4o Mini (support)'],
    ['anthropic/claude-opus-5-6', 'Claude Opus 5.6'],
    ['mistral-large-2512', 'Mistral Large 2512'],
    ['meta-llama/Llama-3.3-70B-Instruct', 'Llama 3.3 70B Instruct'],
    ['llama3.3:70b', 'Llama 3.3 70B'],
    ['deepseek-r1:latest', 'DeepSeek R1'],
    ['google/gemma-4-26b-a4b-it:free', 'Gemma 4 26B A4B (free)'],
    ['/', '/'],
    ['', '']
  ]) {
    assert.equal(modelNameFromId(id), name)
  }
}

async function testKeysAreCheckedAndStoredEncrypted() {
  const { service, rows } = setup()
  mockFetch(() => [401, { error: { message: `Incorrect API key provided: ${KEY}.` } }])
  await assert.rejects(service.connect('team', 'openai', { apiKey: KEY }), {
    message: 'Incorrect API key provided: •••.'
  })
  await assert.rejects(service.connect('team', 'openai', { apiKey: ' ' }), /Enter an API key/)
  await assert.rejects(service.connect('team', 'constructor', { apiKey: KEY }), /Unknown/)
  mockFetch(() => [200, { data: [{ id: 'whisper-1' }] }])
  await assert.rejects(service.connect('team', 'openai', { apiKey: KEY }), /no models/)
  assert.deepEqual(rows('team'), [])

  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
  await service.connect('team', 'openai', { apiKey: ` ${KEY} ` })
  const [saved] = rows('team')
  assert.ok(!saved.apiKey!.includes(KEY))
  // Without an INTEGRATION_ENCRYPTION_KEY the server's own key is used. It stays readable when
  // that is set later.
  assert.equal(new IntegrationSecrets('form-key').decrypt(saved.apiKey!), KEY)
  assert.equal(new IntegrationSecrets('new', undefined, 'form-key').decrypt(saved.apiKey!), KEY)
}

const answer = {
  id: 'r',
  object: 'response',
  created_at: 1,
  model: 'gpt-6-luna',
  output: [
    {
      type: 'message',
      id: 'm',
      role: 'assistant',
      status: 'completed',
      content: [{ type: 'output_text', text: 'OK', annotations: [] }]
    }
  ],
  usage: { input_tokens: 1, output_tokens: 1 }
}

async function testTheModelIsTriedBeforeItIsUsed() {
  const { service, choices } = setup()
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-6.2-sol' }] }])
  await service.connect('team', 'openai', { apiKey: KEY })
  await assert.rejects(
    service.select('team', 'default', 'google', 'gemini'),
    /Connect this AI provider/
  )

  mockFetch(() => [429, { error: { message: `Quota exceeded for ${KEY}` } }])
  await assert.rejects(service.select('team', 'default', 'openai', 'gpt-6-luna'), {
    message: "This model didn't work: Quota exceeded for •••"
  })
  assert.equal(await service.selectedModel('team', 'forms'), null)

  const requests = mockFetch(() => [200, answer])
  await service.select('team', 'default', 'openai', 'gpt-6-luna')
  // Its name comes from the list, or from the id when that fails like here.
  assert.equal(choices('team')[0].modelName, 'GPT-6 Luna')
  requests.sort((a, b) => b.url.localeCompare(a.url))
  assert.equal(requests.length, 2)
  assert.equal(requests[0].url, 'https://api.openai.com/v1/responses')
  assert.equal(requests[0].headers.get('authorization'), `Bearer ${KEY}`)
  assert.equal(requests[0].body.model, 'gpt-6-luna')
  assert.equal(requests[0].body.store, false)
  assert.equal(requests[0].body.tools.length, 1)
  assert.equal(((await service.selectedModel('team', 'forms')) as any).modelId, 'gpt-6-luna')

  // A new key keeps the model while it can still use it.
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
  await service.connect('team', 'openai', { apiKey: 'other' })
  assert.equal(choices('team')[0].modelId, 'gpt-6-luna')
  mockFetch(() => [200, { data: [{ id: 'gpt-6.2-sol' }] }])
  await service.connect('team', 'openai', { apiKey: 'other' })
  assert.deepEqual(choices('team'), [])
}

async function testAFeatureCanHaveItsOwnModel() {
  const { service, choices } = setup()
  const modelId = async (feature: string) =>
    ((await service.selectedModel('team', feature)) as any)?.modelId
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-6.2-sol' }] }])
  await service.connect('team', 'openai', { apiKey: KEY })

  // Without a default, only the feature with a model works.
  const requests = mockFetch(() => [200, answer])
  await service.select('team', 'translations', 'openai', 'gpt-6-luna')
  // Translating needs no tools, so a model without them will do.
  assert.equal(requests.find(({ url }) => url.endsWith('/responses'))!.body.tools, undefined)
  assert.deepEqual(
    [await modelId('forms'), await modelId('translations')],
    [undefined, 'gpt-6-luna']
  )
  assert.equal(await service.isConfigured('team', 'forms'), false)
  assert.equal(await service.isConfigured('team', 'translations'), true)
  assert.equal(await service.choice('team', 'agent'), undefined)

  await service.select('team', 'default', 'openai', 'gpt-6.2-sol')
  assert.deepEqual(
    [await modelId('forms'), await modelId('translations')],
    ['gpt-6.2-sol', 'gpt-6-luna']
  )

  assert.equal((await service.choice('team', 'agent'))?.modelName, 'GPT-6.2 Sol')

  // A new key only clears what it can't use.
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
  await service.connect('team', 'openai', { apiKey: 'other' })
  assert.deepEqual(choices('team'), [
    { feature: 'translations', provider: 'openai', modelId: 'gpt-6-luna', modelName: 'GPT-6 Luna' }
  ])

  mockFetch(() => [200, answer])
  await service.select('team', 'default', 'openai', 'gpt-6.2-sol')
  assert.equal(await service.reset('team', 'translations'), true)
  assert.equal(await modelId('translations'), 'gpt-6.2-sol')
}

async function testOneFailingProviderDoesNotHideTheOthers() {
  const { service, rows, choices } = setup()
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
  await service.connect('team', 'openai', { apiKey: KEY })
  await service.connect('team', 'anthropic', { apiKey: KEY })
  rows('team').push(
    {
      provider: 'google',
      baseUrl: null,
      apiKey: new IntegrationSecrets('lost').encrypt(KEY)
    },
    { provider: 'from-a-later-version', baseUrl: null, apiKey: null }
  )
  choices('team').push({
    feature: 'default',
    provider: 'from-a-later-version',
    modelId: 'x',
    modelName: 'X'
  })
  mockFetch(({ url }) =>
    url.includes('anthropic')
      ? [500, null]
      : [200, { data: [{ id: 'gpt-6-luna', display_name: 'x' }] }]
  )
  assert.deepEqual(await service.listModels('team'), [
    {
      provider: 'openai',
      models: [{ id: 'gpt-6-luna', name: 'GPT-6 Luna', efforts: openAIEfforts('gpt-6-luna') }]
    },
    { provider: 'anthropic', models: [], error: 'The provider answered with status 500' },
    {
      provider: 'google',
      models: [],
      error: "The saved AI provider key can't be read. Enter it again."
    }
  ])
  assert.equal(await service.selectedModel('team', 'forms'), null)
}

async function testTheServerModelIsTheFallback() {
  const { service } = setup()
  const { OPENAI_API_KEY, OPENAI_BASE_URL } = environments
  try {
    environments.OPENAI_API_KEY = ''
    assert.equal(await service.isConfigured('team', 'forms'), false)
    assert.equal(service.serverModelId, null)
    await assert.rejects(
      service.getModel('team', 'forms'),
      /Choose an AI model in the workspace settings/
    )

    environments.OPENAI_API_KEY = 'server-key'
    assert.equal(await service.isConfigured('team', 'forms'), true)
    assert.equal(await service.selectedModel('team', 'forms'), null)
    const compatible: any = await service.getModel('team', 'forms')
    assert.equal(compatible.provider, 'openai.chat')
    environments.OPENAI_BASE_URL = ''
    const openai: any = await service.getModel('team', 'forms')
    assert.equal(openai.provider, 'openai.responses')
    assert.equal(openai.modelId, 'gpt-6-luna')

    mockFetch(() => [200, { data: [{ id: 'gpt-6.2-sol' }] }])
    await service.connect('team', 'openai', { apiKey: KEY })
    mockFetch(() => [200, answer])
    await service.select('team', 'default', 'openai', 'gpt-6.2-sol')
    assert.equal(((await service.getModel('team', 'forms')) as any).modelId, 'gpt-6.2-sol')
    assert.equal(((await service.getModel('other', 'forms')) as any).modelId, 'gpt-6-luna')
  } finally {
    Object.assign(environments, { OPENAI_API_KEY, OPENAI_BASE_URL })
  }
}

async function testCustomServers() {
  globalThis.fetch = realFetch
  const seen: { url?: string; authorization?: string }[] = []
  const server = createServer((req, res) => {
    seen.push({ url: req.url, authorization: req.headers.authorization })
    if (req.url === '/moved/models') return res.writeHead(302, { Location: '/v1/models' }).end()
    res.setHeader('content-type', 'application/json')
    if (req.url === '/v1/models') return res.end('{"data":[{"id":"llama"}]}')
    if (req.url === '/v1/chat/completions') {
      return res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }]
        })
      )
    }
    res.writeHead(404).end('{"error":"not found"}')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const { service, rows, choices } = setup()
  try {
    for (const baseUrl of ['', 'nope', 'ftp://example.com', 'https://a:b@example.com/v1']) {
      await assert.rejects(service.connect('team', 'custom', { baseUrl }), /valid base URL/)
    }
    // Private addresses are refused, like for webhooks.
    await assert.rejects(service.connect('team', 'custom', { baseUrl: `${origin}/v1` }), /Private/)
    assert.equal(seen.length, 0)

    process.env.ALLOW_PRIVATE_OUTBOUND = 'true'
    await assert.rejects(service.connect('team', 'custom', { baseUrl: origin }), /not found/)
    await assert.rejects(service.connect('team', 'custom', { baseUrl: `${origin}/moved` }))
    assert.equal(seen.at(-1)!.url, '/moved/models', 'redirects are not followed')

    await service.connect('team', 'custom', { baseUrl: `${origin}/v1/` })
    assert.deepEqual(rows('team'), [{ provider: 'custom', baseUrl: `${origin}/v1`, apiKey: null }])
    await service.select('team', 'default', 'custom', 'llama')
    assert.ok(seen.some(({ url }) => url === '/v1/chat/completions'))
    assert.ok(seen.every(({ authorization }) => !authorization))
    assert.equal(choices('team')[0].modelId, 'llama')

    // The address is checked again on every use.
    delete process.env.ALLOW_PRIVATE_OUTBOUND
    const count = seen.length
    await assert.rejects(service.select('team', 'default', 'custom', 'llama'), /Private/)
    assert.equal(seen.length, count)
  } finally {
    delete process.env.ALLOW_PRIVATE_OUTBOUND
    server.closeAllConnections()
    server.close()
  }
}

async function testOnlyOwnersManageModels() {
  const { service, rows } = setup()
  const throttled: string[] = []
  const resolver = new AISettingsResolver(service, {
    throttler: async (key: string) => void throttled.push(key)
  } as any)
  const owner: any = { id: 'team', isOwner: true }
  const member: any = { id: 'team', isOwner: false }
  const input = {
    teamId: 'team',
    feature: 'forms',
    provider: 'openai',
    modelId: 'gpt-6-luna',
    apiKey: KEY
  }
  const requests = mockFetch(({ url }) => [
    200,
    url.endsWith('/models') ? { data: [{ id: 'gpt-6-luna' }] } : answer
  ])
  for (const name of [
    'aiSettings',
    'aiModels',
    'connectAIProvider',
    'selectAIModel',
    'resetAIModel',
    'disconnectAIProvider'
  ] as const) {
    await assert.rejects((resolver[name] as any)(member, input), /permission/)
  }
  assert.deepEqual([requests.length, throttled.length, rows('team').length], [0, 0, 0])

  assert.equal(await resolver.connectAIProvider(owner, input), true)
  assert.equal(await resolver.selectAIModel(owner, input), true)
  const settings = await resolver.aiSettings(owner, input)
  assert.deepEqual(
    settings.providers.map(({ id, connected }: any) => [id, connected]),
    [
      ['openai', true],
      ['anthropic', false],
      ['google', false],
      ['mistral', false],
      ['openrouter', false],
      ['custom', false]
    ]
  )
  assert.deepEqual(settings.models, [
    { feature: 'default' },
    { feature: 'agent' },
    { feature: 'forms', provider: 'openai', modelId: 'gpt-6-luna', modelName: 'GPT-6 Luna' },
    { feature: 'translations' }
  ])
  assert.ok(!JSON.stringify(settings).includes(rows('team')[0].apiKey!))
  assert.equal(throttled.length, 2)
  assert.equal(await resolver.resetAIModel(owner, input), true)
  assert.equal(await resolver.disconnectAIProvider(owner, input), true)
  assert.deepEqual(rows('team'), [])
}

async function run() {
  try {
    testNamesFromIds()
    testOpenAIThinkingLevels()
    await testAChatCanUseAnotherModel()
    await testProviderQuirks()
    await testListsOnlyModelsThatCanBeUsed()
    await testKeysAreCheckedAndStoredEncrypted()
    await testTheModelIsTriedBeforeItIsUsed()
    await testAFeatureCanHaveItsOwnModel()
    await testOneFailingProviderDoesNotHideTheOthers()
    await testTheServerModelIsTheFallback()
    await testCustomServers()
    await testOnlyOwnersManageModels()
  } finally {
    globalThis.fetch = realFetch
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
