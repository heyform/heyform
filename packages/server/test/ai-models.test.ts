import { generateImage, wrapLanguageModel } from 'ai'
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
delete process.env.OPENAI_API_KEY
delete process.env.OPENAI_GPT_MODEL
process.env.OPENAI_BASE_URL = ''
process.env.ANTHROPIC_BASE_URL = ''
const {
  AI_PROVIDERS,
  openAIEfforts,
  openAIReads,
  jsonTemperature
} = require('../src/service/ai-providers')
const env = require('@environments')
assert.equal(env.OPENAI_BASE_URL, undefined)
assert.equal(process.env.ANTHROPIC_BASE_URL, undefined)
assert.equal(env.OPENAI_GPT_MODEL, 'gpt-6-luna')
// The AI SDK reads this one by itself. A workspace's key must never go there.
process.env.OPENAI_BASE_URL = 'https://server.example/v1'

const { ContextLimitError, fitContext } = require('../src/agent/agent-context')
const { AI_IMAGE_PROVIDERS } = require('../src/service/ai-image-models')
const { AISettingsResolver } = require('../src/resolver/team/ai-settings.resolver')
const { AIModelService } = require('../src/service/ai-model.service')
const { modelNameFromId } = require('../src/service/ai-model-name')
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
  const team = { ownerId: 'owner' }
  let locked = false
  const teams = {
    withMembershipLock: async (_: string, write: () => Promise<unknown>) => {
      locked = true
      try {
        return await write()
      } finally {
        locked = false
      }
    },
    findById: async () => {
      assert.ok(locked)
      return team
    }
  }
  const service = new AIModelService(
    {
      findAll: async (teamId: string) => structuredClone(rows(teamId)),
      save: async (teamId: string, record: AIProviderRecord) => {
        assert.ok(locked)
        const others = rows(teamId).filter(row => row.provider !== record.provider)
        store.set(teamId, [...others, record])
      },
      findModels: async (teamId: string) => structuredClone(choices(teamId)),
      selectModel: async (teamId: string, choice: AIModelChoice) => {
        assert.ok(locked)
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
        assert.ok(locked)
        const kept = rows(teamId).filter(row => row.provider !== provider)
        const removed = kept.length < rows(teamId).length
        store.set(teamId, kept)
        chosen.set(
          teamId,
          choices(teamId).filter(row => row.provider !== provider)
        )
        return removed
      }
    } as any,
    teams
  )
  return { service, rows, choices, team }
}

const ids = (models: { id: string }[]) => models.map(model => model.id)
const list = async (provider: string, body: unknown) => {
  const requests = mockFetch(() => [200, body])
  const models = await AI_PROVIDERS.get(provider)!.listModels({ apiKey: KEY })
  return { models, requests }
}

async function testListsOnlyModelsThatCanBeUsed() {
  for (const provider of ['openai', 'anthropic', 'google', 'mistral', 'openrouter']) {
    assert.deepEqual((await list(provider, {})).models, [])
  }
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
  // Its list doesn't say how much they can read.
  assert.deepEqual(
    openai.models.map((model: any) => model.contextLength),
    [200_000, 200_000, undefined]
  )
  assert.equal(openai.requests[0].url, 'https://api.openai.com/v1/models')
  assert.equal(openai.requests[0].headers.get('authorization'), `Bearer ${KEY}`)

  const yes = { supported: true }
  const anthropic = await list('anthropic', {
    data: [
      {
        id: 'claude-opus-5-6',
        display_name: 'Claude Opus 5.6',
        max_input_tokens: 1_000_000,
        capabilities: {
          effort: { supported: true, high: yes, low: yes, max: yes, medium: yes, xhigh: null },
          thinking: { supported: true, types: { adaptive: yes, enabled: { supported: false } } },
          image_input: yes,
          pdf_input: { supported: false }
        }
      },
      { id: 'claude-haiku-4-5', display_name: 'Claude Haiku 4.5', capabilities: null }
    ]
  })
  assert.deepEqual(anthropic.models, [
    {
      id: 'claude-opus-5-6',
      name: 'Claude Opus 5.6',
      contextLength: 1_000_000,
      efforts: ['low', 'medium', 'high', 'max'],
      thoughts: true,
      images: true,
      pdfs: false
    },
    {
      id: 'claude-haiku-4-5',
      name: 'Claude Haiku 4.5',
      contextLength: undefined,
      efforts: [],
      thoughts: false,
      images: undefined,
      pdfs: undefined
    }
  ])
  assert.equal(anthropic.requests[0].headers.get('x-api-key'), KEY)

  const generateContent = { supportedGenerationMethods: ['generateContent'] }
  const google = await list('google', {
    models: [
      {
        name: 'models/gemini-3-pro',
        displayName: 'Gemini 3 Pro',
        inputTokenLimit: 1_048_576,
        thinking: true,
        ...generateContent
      },
      { name: 'models/gemma-4', displayName: 'Gemma 4', ...generateContent },
      { name: 'models/gemini-3-flash-tts', displayName: 'TTS', ...generateContent },
      { name: 'models/gemini-3-pro-image', displayName: 'Image', ...generateContent },
      { name: 'models/gemini-nano-banana-3', displayName: 'Nano Banana', ...generateContent },
      { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] }
    ]
  })
  assert.deepEqual(google.models, [
    {
      id: 'gemini-3-pro',
      name: 'Gemini 3 Pro',
      contextLength: 1_048_576,
      efforts: ['low', 'medium', 'high'],
      thoughts: true,
      images: true,
      pdfs: true
    },
    {
      id: 'gemma-4',
      name: 'Gemma 4',
      contextLength: undefined,
      efforts: [],
      thoughts: false,
      images: true,
      pdfs: undefined
    }
  ])
  assert.equal(google.requests[0].headers.get('x-goog-api-key'), KEY)
  assert.ok(!google.requests[0].url.includes(KEY))

  const capabilities = { completion_chat: true, function_calling: true, vision: false }
  const mistral = await list('mistral', {
    data: [
      { id: 'mistral-large-2512', aliases: ['mistral-large-latest'], capabilities },
      {
        id: 'mistral-large-latest',
        aliases: ['mistral-large-2512'],
        capabilities: { ...capabilities, vision: true },
        max_context_length: 262_144
      },
      { id: 'codestral-2508', aliases: [], capabilities, reasoning_efforts: ['none', 'high'] },
      { id: 'mistral-ocr', capabilities: { ...capabilities, function_calling: false } }
    ]
  })
  assert.deepEqual(mistral.models, [
    {
      id: 'mistral-large-latest',
      name: 'Mistral Large (latest)',
      contextLength: 262_144,
      efforts: [],
      images: true,
      pdfs: true
    },
    {
      id: 'codestral-2508',
      name: 'Codestral 2508',
      contextLength: undefined,
      efforts: ['high'],
      images: false,
      pdfs: true
    }
  ])

  const openrouter = await list('openrouter', {
    data: [
      {
        id: 'a/old',
        name: 'Old',
        created: 1,
        supported_parameters: ['tools'],
        context_length: 32_768,
        top_provider: { context_length: null }
      },
      { id: 'a/new:batch', name: 'New (batch)', created: 2, supported_parameters: ['tools'] },
      { id: 'a/plain', name: 'Plain', created: 3, supported_parameters: ['seed'] },
      {
        id: 'a/new',
        name: 'Maker: New',
        created: 2,
        context_length: 1_000_000,
        top_provider: { context_length: 200_000 },
        architecture: { input_modalities: ['text', 'image'] },
        supported_parameters: ['tools', 'reasoning_effort'],
        reasoning: { supported_efforts: ['max', 'xhigh', 'low', 'minimal'] }
      }
    ]
  })
  assert.deepEqual(openrouter.models, [
    {
      id: 'a/new',
      name: 'New',
      maker: 'Maker',
      contextLength: 200_000,
      efforts: ['low', 'xhigh', 'max'],
      images: true,
      pdfs: true
    },
    {
      id: 'a/old',
      name: 'Old',
      maker: undefined,
      contextLength: 32_768,
      efforts: [],
      images: undefined,
      pdfs: true
    }
  ])
  // Its list is public, so the key is checked separately.
  assert.equal(openrouter.requests[0].url, 'https://openrouter.ai/api/v1/key')
  assert.equal(openrouter.requests[1].url, 'https://openrouter.ai/api/v1/models')
}

async function testListsModelsThatMakeImages() {
  const models = async (provider: string, body: unknown) => {
    const requests = mockFetch(() => [200, body])
    const access = { apiKey: KEY, baseUrl: 'https://custom.example/v1' }
    const models = await AI_IMAGE_PROVIDERS.get(provider)!.listModels(access)
    assert.equal(requests.length, 1)
    return { models, sent: requests[0] }
  }
  // The others have none
  assert.deepEqual([...AI_IMAGE_PROVIDERS.keys()], ['openai', 'google', 'openrouter', 'custom'])

  const openai = await models('openai', {
    data: [
      { id: 'gpt-image-2', created: 1 },
      { id: 'gpt-6-luna', created: 2 },
      { id: 'gpt-image-2.6-flare', created: 3 }
    ]
  })
  assert.deepEqual(openai.models, [
    { id: 'gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare' },
    { id: 'gpt-image-2', name: 'GPT Image 2' }
  ])

  const generateContent = { supportedGenerationMethods: ['generateContent'] }
  const google = await models('google', {
    models: [
      { name: 'models/gemini-3-pro', displayName: 'Gemini 3 Pro', ...generateContent },
      { name: 'models/gemini-3-pro-image', displayName: 'Gemini 3 Pro Image', ...generateContent },
      { name: 'models/nano-banana-pro', displayName: 'Nano Banana Pro', ...generateContent }
    ]
  })
  // The SDK can only use those that start with gemini
  assert.deepEqual(google.models, [{ id: 'gemini-3-pro-image', name: 'Gemini 3 Pro Image' }])

  const openrouter = await models('openrouter', {
    data: [{ id: 'black-forest-labs/flux.3', name: 'Black Forest Labs: FLUX.3', created: 1 }]
  })
  assert.deepEqual(openrouter.models, [
    { id: 'black-forest-labs/flux.3', name: 'FLUX.3', maker: 'Black Forest Labs' }
  ])
  assert.equal(openrouter.sent.url, 'https://openrouter.ai/api/v1/images/models')
}

async function testMakesImages() {
  const PNG = 'iVBORw0KGgo='
  const { service, choices } = setup()
  assert.equal(await service.imageMaker('team'), undefined)

  // Asks each provider for a shape in its own way
  const make = async (provider: string, modelId: string, answer: unknown) => {
    const requests = mockFetch(() => [200, answer])
    const model = AI_IMAGE_PROVIDERS.get(provider)!
    const { image } = await generateImage({
      model: model.model({ apiKey: KEY }, modelId),
      prompt: 'A cup',
      ...model.options('landscape')
    })
    assert.equal(image.base64, PNG)
    assert.equal(requests.length, 1)
    return requests[0]
  }
  const openai = await make('openai', 'gpt-image-2', { data: [{ b64_json: PNG }] })
  assert.equal(openai.url, 'https://api.openai.com/v1/images/generations')
  assert.equal(openai.headers.get('authorization'), `Bearer ${KEY}`)
  assert.deepEqual(openai.body, {
    model: 'gpt-image-2',
    prompt: 'A cup',
    n: 1,
    size: '1536x1024',
    quality: 'medium',
    output_format: 'jpeg'
  })
  const google = await make('google', 'gemini-3-pro-image', {
    candidates: [
      {
        content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG } }] },
        finishReason: 'STOP'
      }
    ]
  })
  assert.match(google.url, /\/v1beta\/models\/gemini-3-pro-image:generateContent$/)
  assert.equal(google.headers.get('x-goog-api-key'), KEY)
  assert.equal(google.body.generationConfig.imageConfig.aspectRatio, '3:2')
  const openrouter = await make('openrouter', 'maker/draw', { data: [{ b64_json: PNG }] })
  assert.equal(openrouter.url, 'https://openrouter.ai/api/v1/images/generations')
  assert.deepEqual(openrouter.body, {
    model: 'maker/draw',
    prompt: 'A cup',
    n: 1,
    aspect_ratio: '3:2'
  })

  const both = { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-image-2' }] }
  mockFetch(() => [200, both])
  await service.connect('team', 'openai', { apiKey: KEY }, 'owner')
  await service.connect('team', 'anthropic', { apiKey: KEY }, 'owner')
  assert.deepEqual(await service.listImageModels('team'), [
    { provider: 'openai', models: [{ id: 'gpt-image-2', name: 'GPT Image 2' }] }
  ])

  // Choosing one only reads the list, as trying it would cost money.
  let requests = mockFetch(() => [200, both])
  const select = (provider: string, modelId: string) =>
    service.select('team', 'images', provider, modelId, 'owner')
  await assert.rejects(select('openai', 'gpt-6-luna'), /isn't available anymore/)
  await assert.rejects(select('anthropic', 'claude-opus-5-6'), /isn't available anymore/)
  await select('openai', 'gpt-image-2')
  assert.ok(requests.every(({ url }) => url.endsWith('/models')))
  assert.deepEqual(choices('team'), [
    { feature: 'images', provider: 'openai', modelId: 'gpt-image-2', modelName: 'GPT Image 2' }
  ])

  const maker = await service.imageMaker('team')
  assert.equal(maker.modelName, 'GPT Image 2')
  assert.equal(maker.explain(new Error(`Bad key ${KEY}`)), 'Bad key •••')
  requests = mockFetch(() => [200, { data: [{ b64_json: PNG }] }])
  assert.deepEqual(Buffer.from(await maker.generate('A cup', 'square')).toString('base64'), PNG)
  assert.equal(requests[0].body.size, '1024x1024')

  requests = mockFetch(() => [503, { error: { message: 'Unavailable' } }])
  await assert.rejects(maker.generate('A cup', 'square'))
  assert.deepEqual(
    requests.map(request => request.url),
    [openai.url]
  )

  // A new key keeps the model while it can still use it, or while nobody knows.
  mockFetch(() => [200, both])
  await service.connect('team', 'openai', { apiKey: 'other' }, 'owner')
  assert.equal(choices('team').length, 1)
  let calls = 0
  mockFetch(() => (++calls === 1 ? [200, both] : [500, null]))
  await service.connect('team', 'openai', { apiKey: 'other' }, 'owner')
  assert.equal(choices('team').length, 1)
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
  await service.connect('team', 'openai', { apiKey: 'other' }, 'owner')
  assert.deepEqual(choices('team'), [])

  // Owners can turn it off again.
  mockFetch(() => [200, both])
  await select('openai', 'gpt-image-2')
  await assert.rejects(service.clear('team', 'images', 'someone'), /permission/)
  assert.equal(await service.clear('team', 'images', 'owner'), true)
  assert.equal(await service.imageMaker('team'), undefined)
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

function testWhatOpenAIModelsRead() {
  for (const id of [
    'gpt-6-luna',
    'gpt-4o',
    'gpt-4.1-mini',
    'gpt-5-pro',
    'o3',
    'o4-mini',
    'ft:gpt-4o:a'
  ])
    assert.deepEqual(openAIReads(id), { images: true, pdfs: true }, id)
  for (const id of [
    'gpt-4',
    'gpt-4-0613',
    'o3-mini',
    'o3-mini-2025-01-31',
    'o1-mini',
    'ft:gpt-4:a'
  ])
    assert.deepEqual(openAIReads(id), { images: false, pdfs: false }, id)
  assert.equal(openAIReads('gpt-4-turbo').images, true)
}

async function testAChatCanUseAnotherModel() {
  const { service } = setup()
  const luna = { provider: 'openai', modelId: 'gpt-6-luna' }
  await assert.rejects(service.chatModel('team', 'agent', luna), /Choose an AI model/)

  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-4o' }] }])
  await service.connect('team', 'openai', { apiKey: KEY }, 'owner')
  // Connected, but nothing chosen yet
  await assert.rejects(service.chatModel('team', 'agent', luna), /Choose an AI model/)
  mockFetch(() => [200, pingAnswer])
  await service.select('team', 'agent', 'openai', 'gpt-4o', 'owner')

  const requests = mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-4o' }] }])
  const chosen = await service.chatModel('team', 'agent')
  assert.deepEqual([chosen.modelName, chosen.efforts], ['GPT-4o', []])
  assert.deepEqual(chosen.providerOptions, {})
  const picked = await service.chatModel('team', 'agent', luna)
  assert.deepEqual([picked.modelId, picked.modelName], ['gpt-6-luna', 'GPT-6 Luna'])
  assert.equal(picked.efforts.length, 5)
  assert.deepEqual(picked.providerOptions, { openai: { reasoningSummary: 'auto' } })
  assert.equal(picked.explain(new Error(`Bad key ${KEY}`)), 'Bad key •••')
  assert.deepEqual(ids((await service.listRecentModels('team'))[0].models), [
    'gpt-6-luna',
    'gpt-4o'
  ])
  // The list is only read once, but again for a new key.
  assert.equal(requests.length, 1)
  await service.connect('team', 'openai', { apiKey: 'other' }, 'owner')
  await service.listRecentModels('team')
  assert.equal(requests.length, 3)
  await service.connect('team', 'openai', {}, 'owner')
  await service.listRecentModels('team')
  assert.equal(requests.length, 5, 'reconnecting with the same key drops the cached list')

  for (const other of [
    { provider: 'openai', modelId: '../files' },
    { provider: 'anthropic', modelId: 'gpt-6-luna' },
    { provider: 'constructor', modelId: 'gpt-6-luna' }
  ]) {
    await assert.rejects(service.chatModel('team', 'agent', other), /isn't available anymore/)
  }

  // Both the workspace and a continued chat keep working while the provider can't list models.
  const down = setup()
  mockFetch(() => [200, { data: [{ id: 'gpt-4o' }] }])
  await down.service.connect('team', 'openai', { apiKey: KEY }, 'owner')
  mockFetch(() => [200, pingAnswer])
  await down.service.select('team', 'agent', 'openai', 'gpt-4o', 'owner')
  mockFetch(() => [500, { error: { message: 'Down' } }])
  assert.equal((await down.service.chatModel('team', 'agent')).modelName, 'GPT-4o')
  assert.equal((await down.service.chatModel('team', 'agent', luna)).modelName, 'GPT-6 Luna')
  await assert.rejects(
    down.service.chatModel('team', 'agent', { ...luna, modelId: '../files' }),
    /isn't available anymore/
  )
  const refreshed = mockFetch(() => [200, { data: [{ id: 'gpt-4o' }] }])
  await down.service.listModels('team')
  await assert.rejects(down.service.chatModel('team', 'agent', luna), /isn't available anymore/)
  assert.equal(refreshed.length, 1)
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
  await down.service.listModels('team')
  await assert.rejects(down.service.chatModel('team', 'agent'), /isn't available anymore/)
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
    ['gpt-image-2.6-flare', 'GPT Image 2.6 Flare'],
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
  await assert.rejects(service.connect('team', 'openai', { apiKey: KEY }, 'owner'), {
    message: 'Incorrect API key provided: •••.'
  })
  await assert.rejects(
    service.connect('team', 'openai', { apiKey: ' ' }, 'owner'),
    /Enter an API key/
  )
  await assert.rejects(service.connect('team', 'constructor', { apiKey: KEY }, 'owner'), /Unknown/)
  mockFetch(() => [200, { data: [{ id: 'whisper-1' }] }])
  await assert.rejects(service.connect('team', 'openai', { apiKey: KEY }, 'owner'), /no models/)
  assert.deepEqual(rows('team'), [])

  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
  await service.connect('team', 'openai', { apiKey: ` ${KEY} ` }, 'owner')
  const [saved] = rows('team')
  assert.ok(!saved.apiKey!.includes(KEY))
  // Without an INTEGRATION_ENCRYPTION_KEY the server's own key is used. It stays readable when
  // that is set later.
  assert.equal(new IntegrationSecrets('form-key').decrypt(saved.apiKey!), KEY)
  assert.equal(new IntegrationSecrets('new', undefined, 'form-key').decrypt(saved.apiKey!), KEY)
  const requests = mockFetch(() => [200, { data: [{ id: 'gpt-4o' }] }])
  await service.connect('team', 'openai', { apiKey: ' ' }, 'owner')
  assert.equal(requests[0].headers.get('authorization'), `Bearer ${KEY}`)
  assert.equal(rows('team')[0].apiKey, saved.apiKey)
  await assert.rejects(
    service.connect('team', 'openai', { clearApiKey: true }, 'owner'),
    /Enter an API key/
  )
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

const pingAnswer = {
  ...answer,
  output: [{ type: 'function_call', id: 'fc', call_id: 'call', name: 'ping', arguments: '{}' }]
}

async function testTheModelIsTriedBeforeItIsUsed() {
  const { service, choices } = setup()
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-6.2-sol' }] }])
  await service.connect('team', 'openai', { apiKey: KEY }, 'owner')
  await assert.rejects(
    service.select('team', 'agent', 'google', 'gemini', 'owner'),
    /Connect this AI provider/
  )

  mockFetch(() => [429, { error: { message: `Quota exceeded for ${KEY}` } }])
  await assert.rejects(service.select('team', 'agent', 'openai', 'gpt-6-luna', 'owner'), {
    message: "This model didn't work: Quota exceeded for •••"
  })
  assert.equal(await service.selectedModel('team', 'agent'), null)

  mockFetch(() => [200, answer])
  await assert.rejects(
    service.select('team', 'agent', 'openai', 'gpt-6-luna', 'owner'),
    /doesn't support tool calls/
  )
  assert.deepEqual(choices('team'), [])
  const requests = mockFetch(() => [200, pingAnswer])
  await service.select('team', 'agent', 'openai', 'gpt-6-luna', 'owner')
  // Its name comes from the list, or from the id when that fails like here.
  assert.equal(choices('team')[0].modelName, 'GPT-6 Luna')
  requests.sort((a, b) => b.url.localeCompare(a.url))
  assert.equal(requests.length, 2)
  assert.equal(requests[0].url, 'https://api.openai.com/v1/responses')
  assert.equal(requests[0].headers.get('authorization'), `Bearer ${KEY}`)
  assert.equal(requests[0].body.model, 'gpt-6-luna')
  assert.equal(requests[0].body.store, false)
  assert.equal(requests[0].body.tools.length, 1)
  assert.deepEqual(requests[0].body.tool_choice, { type: 'function', name: 'ping' })
  assert.equal(((await service.selectedModel('team', 'agent')) as any).modelId, 'gpt-6-luna')

  // A new key keeps the model while it can still use it.
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
  await service.connect('team', 'openai', { apiKey: 'other' }, 'owner')
  assert.equal(choices('team')[0].modelId, 'gpt-6-luna')
  mockFetch(() => [200, { data: [{ id: 'gpt-6.2-sol' }] }])
  await service.connect('team', 'openai', { apiKey: 'other' }, 'owner')
  assert.deepEqual(choices('team'), [])
}

async function testAFeatureCanHaveItsOwnModel() {
  const { service, choices } = setup()
  const modelId = async (feature: string) =>
    ((await service.selectedModel('team', feature)) as any)?.modelId
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-6.2-sol' }] }])
  await service.connect('team', 'openai', { apiKey: KEY }, 'owner')

  // Only the feature with a model works.
  const requests = mockFetch(() => [200, answer])
  await service.select('team', 'translations', 'openai', 'gpt-6-luna', 'owner')
  // Translating needs no tools, so a model without them will do.
  assert.equal(requests.find(({ url }) => url.endsWith('/responses'))!.body.tools, undefined)
  assert.deepEqual(
    [await modelId('agent'), await modelId('translations')],
    [undefined, 'gpt-6-luna']
  )
  assert.equal(await service.isConfigured('team', 'agent'), false)
  assert.equal(await service.isConfigured('team', 'translations'), true)
  assert.equal(await service.choice('team', 'agent'), undefined)

  mockFetch(() => [200, pingAnswer])
  await service.select('team', 'agent', 'openai', 'gpt-6.2-sol', 'owner')
  assert.deepEqual(
    [await modelId('agent'), await modelId('translations')],
    ['gpt-6.2-sol', 'gpt-6-luna']
  )

  // A new key only clears what it can't use.
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
  await service.connect('team', 'openai', { apiKey: 'other' }, 'owner')
  assert.deepEqual(choices('team'), [
    { feature: 'translations', provider: 'openai', modelId: 'gpt-6-luna', modelName: 'GPT-6 Luna' }
  ])
}

async function testOneFailingProviderDoesNotHideTheOthers() {
  const { service, rows, choices } = setup()
  mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
  await service.connect('team', 'openai', { apiKey: KEY }, 'owner')
  await service.connect('team', 'anthropic', { apiKey: KEY }, 'owner')
  rows('team').push(
    {
      provider: 'google',
      baseUrl: null,
      apiKey: new IntegrationSecrets('lost').encrypt(KEY)
    },
    { provider: 'from-a-later-version', baseUrl: null, apiKey: null }
  )
  choices('team').push({
    feature: 'translations',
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
      models: [
        {
          id: 'gpt-6-luna',
          name: 'GPT-6 Luna',
          contextLength: 200_000,
          efforts: openAIEfforts('gpt-6-luna'),
          thoughts: true,
          images: true,
          pdfs: true
        }
      ]
    },
    { provider: 'anthropic', models: [], error: 'The provider answered with status 500' },
    {
      provider: 'google',
      models: [],
      error: "The saved AI provider key can't be read. Enter it again."
    }
  ])
  assert.equal(await service.selectedModel('team', 'translations'), null)
}

async function testThereIsNoModelUntilOneIsChosen() {
  const { service } = setup()
  assert.equal(await service.isConfigured('team', 'translations'), false)
  assert.equal(await service.selectedModel('team', 'translations'), null)
  await assert.rejects(
    service.getModel('team', 'translations'),
    /Choose an AI model in the workspace settings/
  )

  mockFetch(() => [200, { data: [{ id: 'gpt-6.2-sol' }] }])
  await service.connect('team', 'openai', { apiKey: KEY }, 'owner')
  mockFetch(() => [200, answer])
  await service.select('team', 'translations', 'openai', 'gpt-6.2-sol', 'owner')
  assert.equal(await service.isConfigured('team', 'translations'), true)
  assert.equal(((await service.getModel('team', 'translations')) as any).modelId, 'gpt-6.2-sol')
  await assert.rejects(service.getModel('other', 'translations'), /Choose an AI model/)
}

async function testLegacyTranslations() {
  const { service } = setup()
  const resolver = new AISettingsResolver(service, {})
  const modelId = env.OPENAI_GPT_MODEL
  env.OPENAI_API_KEY = 'legacy-key'
  try {
    const settings = await resolver.aiSettings({ id: 'team', isOwner: true }, {})
    assert.deepEqual(settings.legacyModel, {
      name: modelNameFromId(modelId),
      features: ['translations']
    })
    assert.ok(!JSON.stringify(settings).includes(env.OPENAI_API_KEY))
    assert.equal(await service.isConfigured('team', 'translations'), true)
    assert.equal((await service.selectedModel('team', 'translations')).modelId, modelId)
    assert.equal(await service.isConfigured('team', 'agent'), false)
    assert.equal(await service.selectedModel('team', 'agent'), null)
    await assert.rejects(service.getModel('team', 'agent'), /Choose an AI model/)
    for (const baseURL of [undefined, 'https://server.example/v1']) {
      env.OPENAI_BASE_URL = baseURL
      const model = await service.getModel('team', 'translations')
      const requests = mockFetch(() => [401, { error: { message: 'Reached' } }])
      await assert.rejects(model.doGenerate({ prompt: [] }), /Reached/)
      assert.equal(requests[0].url, `${baseURL || 'https://api.openai.com/v1'}/chat/completions`)
      assert.equal(requests[0].headers.get('authorization'), 'Bearer legacy-key')
      assert.equal(requests[0].body.model, modelId)
      // The default is a reasoning model, which rejects a temperature
      assert.equal(jsonTemperature(model), undefined)
    }
    mockFetch(() => [200, { data: [{ id: 'gpt-6-luna' }] }])
    await service.connect('team', 'openai', { apiKey: KEY }, 'owner')
    mockFetch(() => [200, answer])
    await service.select('team', 'translations', 'openai', 'gpt-6-luna', 'owner')
    const workspace = await service.getModel('team', 'translations')
    assert.equal(workspace.modelId, 'gpt-6-luna')
    assert.equal(jsonTemperature(workspace), undefined)
    assert.equal((await service.getModel('other', 'translations')).modelId, modelId)
  } finally {
    env.OPENAI_API_KEY = undefined
    env.OPENAI_BASE_URL = undefined
  }
}

async function testCustomServers() {
  globalThis.fetch = realFetch
  const seen: { url?: string; authorization?: string }[] = []
  const server = createServer(async (req, res) => {
    seen.push({ url: req.url, authorization: req.headers.authorization })
    let body = ''
    for await (const chunk of req) body += chunk
    if (req.url === '/moved/models') return res.writeHead(302, { Location: '/v1/models' }).end()
    res.setHeader('content-type', 'application/json')
    if (req.url === '/v1/models') {
      // As vLLM, llama.cpp, LiteLLM, Groq, DeepInfra, OpenRouter and Ollama list them
      const rows = [
        { id: 'llama', max_model_len: 8192 },
        { id: 'b', meta: { n_ctx: 4096, n_ctx_train: 131_072 } },
        { id: 'c', max_input_tokens: 16_384 },
        { id: 'd', context_window: 32_768 },
        { id: 'e', metadata: { context_length: 65_536 } },
        { id: 'f', max_model_len: null, context_length: 131_072 },
        { id: 'g' },
        { id: 'flux-schnell' }
      ]
      return res.end(JSON.stringify({ data: rows }))
    }
    if (body && JSON.parse(body).stream) {
      res.setHeader('content-type', 'text/event-stream')
      const message = 'This needs more than the context length.'
      return res.end(`data: ${JSON.stringify({ error: { message } })}\n\n`)
    }
    if (req.url === '/v1/chat/completions') {
      return res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  { id: 'call', type: 'function', function: { name: 'ping', arguments: '{}' } }
                ]
              },
              finish_reason: 'tool_calls'
            }
          ]
        })
      )
    }
    res.writeHead(404).end('{"error":"not found"}')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const { service, rows, choices } = setup()
  try {
    for (const baseUrl of [
      '',
      'nope',
      'ftp://example.com',
      'https://a:b@example.com/v1',
      'http://example.com/v1'
    ]) {
      await assert.rejects(
        service.connect('team', 'custom', { baseUrl }, 'owner'),
        /valid base URL/
      )
    }
    // Private addresses are refused, like for webhooks.
    await assert.rejects(
      service.connect('team', 'custom', { baseUrl: `${origin}/v1` }, 'owner'),
      /Private/
    )
    assert.equal(seen.length, 0)

    process.env.ALLOW_PRIVATE_OUTBOUND = 'true'
    await assert.rejects(
      service.connect('team', 'custom', { baseUrl: 'http://8.8.8.8/v1' }, 'owner'),
      /valid base URL/
    )
    await assert.rejects(
      service.connect('team', 'custom', { baseUrl: origin }, 'owner'),
      /not found/
    )
    await assert.rejects(service.connect('team', 'custom', { baseUrl: `${origin}/moved` }, 'owner'))
    assert.equal(seen.at(-1)!.url, '/moved/models', 'redirects are not followed')

    await service.connect('team', 'custom', { baseUrl: `${origin}/v1/` }, 'owner')
    assert.deepEqual(rows('team'), [{ provider: 'custom', baseUrl: `${origin}/v1`, apiKey: null }])
    await service.select('team', 'agent', 'custom', 'llama', 'owner')
    assert.ok(seen.some(({ url }) => url === '/v1/chat/completions'))
    assert.ok(seen.every(({ authorization }) => !authorization))
    assert.equal(choices('team')[0].modelId, 'llama')
    const [{ models }] = await service.listModels('team')
    assert.deepEqual(
      models.map((model: any) => model.contextLength),
      [8192, 4096, 16_384, 32_768, 65_536, 131_072, undefined, undefined]
    )
    // Few servers say which models make images, so the name has to do.
    const [images] = await service.listImageModels('team')
    assert.deepEqual(ids(images.models), ['flux-schnell'])
    const { model, contextLength } = await service.chatModel('team', 'agent')
    assert.equal(contextLength, 8192)
    // LM Studio accepts a message that is too long and refuses it in the stream.
    const prompt = [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }]
    const limited = wrapLanguageModel({ model, middleware: fitContext(contextLength) })
    await assert.rejects(async () => limited.doStream({ prompt } as any), ContextLimitError)

    const baseUrl = `${origin}/v1`
    await service.connect('team', 'custom', { baseUrl, apiKey: KEY }, 'owner')
    const encrypted = rows('team')[0].apiKey
    await service.connect('team', 'custom', { baseUrl }, 'owner')
    assert.equal(seen.at(-1)!.authorization, `Bearer ${KEY}`)
    assert.equal(rows('team')[0].apiKey, encrypted)
    // The saved key never goes to another address.
    const sent = seen.length
    await assert.rejects(
      service.connect('team', 'custom', { baseUrl: `${origin}/other` }, 'owner'),
      /Enter the API key again/
    )
    assert.equal(seen.length, sent)
    await service.connect('team', 'custom', { baseUrl, clearApiKey: true }, 'owner')
    assert.equal(seen.at(-1)!.authorization, undefined)
    assert.equal(rows('team')[0].apiKey, null)

    // The address is checked again on every use.
    delete process.env.ALLOW_PRIVATE_OUTBOUND
    const count = seen.length
    await assert.rejects(service.select('team', 'agent', 'custom', 'llama', 'owner'), /Private/)
    assert.equal(seen.length, count)
  } finally {
    delete process.env.ALLOW_PRIVATE_OUTBOUND
    server.closeAllConnections()
    server.close()
  }
}

async function testMembershipAndConnectionAreRechecked() {
  const { service, rows, choices, team } = setup()
  const connect = () => service.connect('team', 'openai', { apiKey: KEY }, 'owner')
  const select = () => service.select('team', 'translations', 'openai', 'gpt-4o', 'owner')
  mockFetch(() => {
    team.ownerId = 'other'
    return [200, { data: [{ id: 'gpt-4o' }] }]
  })
  await assert.rejects(connect(), /permission/)
  assert.deepEqual(rows('team'), [])
  team.ownerId = 'owner'
  mockFetch(() => [200, { data: [{ id: 'gpt-4o' }] }])
  await connect()
  mockFetch(() => {
    team.ownerId = 'other'
    return [200, answer]
  })
  await assert.rejects(select(), /permission/)
  await assert.rejects(service.disconnect('team', 'openai', 'owner'), /permission/)
  assert.equal(rows('team').length, 1)
  team.ownerId = 'owner'
  mockFetch(() => {
    rows('team').pop()
    return [200, answer]
  })
  await assert.rejects(select(), /Connect this AI provider first/)
  assert.deepEqual(choices('team'), [])
}

async function testOnlyOwnersManageModels() {
  const { service, rows } = setup()
  const throttled: string[] = []
  const resolver = new AISettingsResolver(service, {
    throttler: async (key: string) => void throttled.push(key)
  } as any)
  const user = { id: 'owner' }
  const owner: any = { id: 'team', isOwner: true }
  const member: any = { id: 'team', isOwner: false }
  const input = {
    teamId: 'team',
    feature: 'translations',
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
    'aiImageModels',
    'clearAIModel',
    'connectAIProvider',
    'selectAIModel',
    'disconnectAIProvider'
  ] as const) {
    await assert.rejects((resolver[name] as any)(member, input), /permission/)
  }
  assert.deepEqual([requests.length, throttled.length, rows('team').length], [0, 0, 0])

  assert.equal(await resolver.connectAIProvider(owner, input, user), true)
  assert.equal(await resolver.selectAIModel(owner, input, user), true)
  const settings = await resolver.aiSettings(owner, input)
  assert.equal(settings.legacyModel, undefined)
  assert.deepEqual(
    settings.providers.filter((row: any) => row.hasApiKey).map((row: any) => row.id),
    ['openai']
  )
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
    { feature: 'agent' },
    { feature: 'images' },
    { feature: 'translations', provider: 'openai', modelId: 'gpt-6-luna', modelName: 'GPT-6 Luna' }
  ])
  assert.ok(!JSON.stringify(settings).includes(rows('team')[0].apiKey!))
  assert.equal(throttled.length, 2)
  assert.equal(await resolver.disconnectAIProvider(owner, input, user), true)
  assert.deepEqual(rows('team'), [])
}

async function run() {
  try {
    testNamesFromIds()
    testOpenAIThinkingLevels()
    testWhatOpenAIModelsRead()
    await testAChatCanUseAnotherModel()
    await testProviderQuirks()
    await testListsOnlyModelsThatCanBeUsed()
    await testListsModelsThatMakeImages()
    await testMakesImages()
    await testKeysAreCheckedAndStoredEncrypted()
    await testTheModelIsTriedBeforeItIsUsed()
    await testAFeatureCanHaveItsOwnModel()
    await testOneFailingProviderDoesNotHideTheOthers()
    await testThereIsNoModelUntilOneIsChosen()
    await testLegacyTranslations()
    await testCustomServers()
    await testMembershipAndConnectionAreRechecked()
    await testOnlyOwnersManageModels()
  } finally {
    globalThis.fetch = realFetch
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
