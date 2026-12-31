// @vitest-environment jsdom
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AISettingsService } from '../src/services'
import { translateAIError } from '../src/utils/ai-errors'

import i18n from '../src/i18n'
import AIAgentSettings from '../src/pages/workspace/AIAgentSettings'
import { useAIModelsStore } from '../src/store'
import type { AIModelChoiceType, AIProviderType } from '../src/types'

let root: Root
let container: HTMLDivElement
let providers: AIProviderType[]
let models: AIModelChoiceType[]

const provider = (id: string, name: string, values: Partial<AIProviderType> = {}) => ({
  id,
  name,
  keyUrl: `https://${id}.example/keys`,
  needsBaseUrl: false,
  connected: false,
  hasApiKey: false,
  ...values
})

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
  localStorage.clear()
  useAIModelsStore.setState({ lists: {}, preferences: {} })
  providers = [
    provider('openai', 'OpenAI'),
    provider('custom', 'OpenAI-compatible', { needsBaseUrl: true, keyUrl: undefined })
  ]
  models = [{ feature: 'agent' }, { feature: 'translations' }]
  vi.spyOn(AISettingsService, 'get').mockImplementation(async () => ({
    providers: structuredClone(providers),
    models: structuredClone(models)
  }))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

async function render(page: 'providers' | 'default-models' = 'default-models', state?: object) {
  const path = '/workspace/:workspaceId/settings/ai-agent'
  await act(async () =>
    root.render(
      <MemoryRouter
        initialEntries={[{ pathname: `/workspace/team/settings/ai-agent/${page}`, state }]}
      >
        <Routes>
          <Route path={`${path}/providers`} element={<AIAgentSettings page="providers" />} />
          <Route
            path={`${path}/default-models`}
            element={<AIAgentSettings page="default-models" />}
          />
        </Routes>
      </MemoryRouter>
    )
  )
}

const text = () => document.body.textContent
const link = (label: string) =>
  [...container.querySelectorAll('a')].find(row => row.textContent === label)!
const button = (label: string, parent: ParentNode = document) =>
  [...parent.querySelectorAll('button')].find(row => row.textContent === label)!
const row = (label: string) =>
  [...document.querySelectorAll('li')].find(li => li.querySelector('h3')?.textContent === label)!
const labelled = (start: string) =>
  document.querySelector<HTMLElement>(`button[aria-label^="${start}"]`)!
const click = (element: Element) =>
  act(async () =>
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  )

async function fill(name: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(`[role=dialog] input#${name}`)!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const submit = () =>
  act(async () =>
    document
      .querySelector('[role=dialog] form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  )

test('connects the first provider and goes on to choosing a model for each feature', async () => {
  const connect = vi.spyOn(AISettingsService, 'connect').mockImplementation(async () => {
    providers[0].connected = true
  })
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([
    { provider: 'openai', models: [{ id: 'gpt-6-luna', name: 'GPT-6 Luna' }] }
  ])
  const select = vi
    .spyOn(AISettingsService, 'select')
    .mockRejectedValueOnce(new Error('Quota exceeded'))
    .mockImplementationOnce(async () => {
      Object.assign(models[0], {
        provider: 'openai',
        modelId: 'gpt-6-luna',
        modelName: 'GPT-6 Luna'
      })
    })

  await render()
  // The features are there, but need a provider first
  await click(row('Agent').querySelector('button')!)
  expect(text()).toContain('Connect a provider first')
  await click(button('Add provider'))
  await submit()
  expect(text()).toContain('Enter an API key')
  expect(connect).not.toHaveBeenCalled()
  await fill('apiKey', 'sk-key')
  await submit()
  expect(connect).toHaveBeenCalledWith('team', 'openai', { apiKey: 'sk-key' })

  expect(document.querySelector('[role=dialog]')!.textContent).toContain('Choose models')
  await click(row('Agent').querySelector('button')!)
  const item = () => document.querySelector('[cmdk-item]')!
  expect(item().textContent).toBe('GPT-6 Luna')
  await click(item())
  expect(text()).toContain('Quota exceeded')
  await click(item())
  expect(select).toHaveBeenLastCalledWith('team', 'agent', 'openai', 'gpt-6-luna')
  expect(document.querySelector('[cmdk-item]')).toBeNull()
  expect(row('Agent').textContent).toContain('GPT-6 Luna')
  expect(row('Translations').textContent).toContain('Choose model')
  await click(button('Done'))
  expect(document.querySelector('[role=dialog]')).toBeNull()

  await click(link('Default models'))
  expect(row('Agent').textContent).toContain('GPT-6 Luna')
})

test('shows a provider whose models fail to load next to the others', async () => {
  providers = [
    provider('openai', 'OpenAI', { connected: true }),
    provider('mistral', 'Mistral', { connected: true })
  ]
  models[0] = {
    feature: 'agent',
    provider: 'openai',
    modelId: 'gpt-6-luna',
    modelName: 'GPT-6 Luna'
  }
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([
    { provider: 'openai', models: [{ id: 'gpt-6-luna', name: 'GPT-6 Luna' }] },
    { provider: 'mistral', models: [], error: 'Invalid API Key' }
  ])
  await render()
  await click(row('Agent').querySelector('button')!)
  expect(document.querySelectorAll('[cmdk-item]')).toHaveLength(1)
  await act(async () =>
    labelled('Show models').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
  )
  const menu = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  await click(menu.find(item => item.textContent === 'Mistral')!)
  expect(document.querySelectorAll('[cmdk-item]')).toHaveLength(0)
  expect(text()).toContain('Invalid API Key')
  expect(text()).not.toContain('No models found')
})

test('each feature has a model of its own', async () => {
  providers[0].connected = true
  models[0] = {
    feature: 'agent',
    provider: 'openai',
    modelId: 'gpt-6-luna',
    modelName: 'GPT-6 Luna'
  }
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([
    {
      provider: 'openai',
      models: [
        { id: 'gpt-6-luna', name: 'GPT-6 Luna' },
        { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' }
      ]
    }
  ])
  const select = vi.spyOn(AISettingsService, 'select').mockImplementation(async () => {
    models[1] = {
      feature: 'translations',
      provider: 'openai',
      modelId: 'gpt-6.2-sol',
      modelName: 'GPT-6.2 Sol'
    }
  })
  await render()
  const items = () => [...document.querySelectorAll('[cmdk-item]')]
  expect(row('Translations').textContent).toContain('Choose model')

  await click(row('Translations').querySelector('button')!)
  expect(items().map(item => item.textContent)).toEqual(['GPT-6 Luna', 'GPT-6.2 Sol'])
  await click(items()[1])
  expect(select).toHaveBeenCalledWith('team', 'translations', 'openai', 'gpt-6.2-sol')
  expect(row('Translations').textContent).toContain('GPT-6.2 Sol')
  expect(row('Agent').textContent).toContain('GPT-6 Luna')
})

test('images can stay off, and be turned off again', async () => {
  providers = [
    provider('openai', 'OpenAI', { connected: true }),
    provider('anthropic', 'Anthropic', { connected: true })
  ]
  const luna = { provider: 'openai', modelId: 'gpt-6-luna', modelName: 'GPT-6 Luna' }
  const image = { provider: 'openai', modelId: 'gpt-image-2', modelName: 'GPT Image 2' }
  models = [
    { feature: 'agent', ...luna },
    { feature: 'images' },
    { feature: 'translations', ...luna }
  ]
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([
    { provider: 'openai', models: [{ id: 'gpt-6-luna', name: 'GPT-6 Luna' }] },
    { provider: 'anthropic', models: [] }
  ])
  const list = vi.spyOn(AISettingsService, 'imageModels').mockResolvedValue([
    { provider: 'openai', models: [] },
    { provider: 'custom', models: [] }
  ])
  const select = vi.spyOn(AISettingsService, 'select').mockImplementation(async () => {
    models[1] = { feature: 'images', ...image }
  })
  const clear = vi.spyOn(AISettingsService, 'clear').mockImplementation(async () => {
    models[1] = { feature: 'images' }
  })
  // The settings only list models for text, so this turns off none of the others.
  useAIModelsStore
    .getState()
    .updatePreferences('team', () => ({ enabled: { openai: ['gpt-6-luna'] } }))

  // It costs extra, so nothing asks for it.
  await render()
  expect(document.querySelector('[role=dialog]')).toBeNull()
  await click(row('Images').querySelector('button')!)
  expect(text()).toContain('None of your providers has a model that generates images')
  await click(row('Images').querySelector('button')!)

  useAIModelsStore.getState().clearLists('team', 'images')
  list.mockResolvedValue([
    { provider: 'openai', models: [{ id: 'gpt-image-2', name: 'GPT Image 2' }] }
  ])
  await click(row('Images').querySelector('button')!)
  const items = () => [...document.querySelectorAll('[cmdk-item]')]
  expect(items().map(item => item.textContent)).toEqual(['GPT Image 2'])
  await click(items()[0])
  expect(select).toHaveBeenCalledWith('team', 'images', 'openai', 'gpt-image-2')
  expect(row('Images').textContent).toContain('GPT Image 2')

  await click(row('Images').querySelector('button')!)
  expect(items().map(item => item.textContent)).toEqual(['Turn off', 'GPT Image 2'])
  await click(items()[0])
  expect(clear).toHaveBeenCalledWith('team', 'images')
  expect(row('Images').textContent).toContain('Choose model')
})

test('says who made a model, and tells models with the same name apart', async () => {
  providers = [provider('openrouter', 'OpenRouter', { connected: true })]
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([
    {
      provider: 'openrouter',
      models: [
        { id: 'anthropic/claude-opus-5.6', name: 'Claude Opus 5.6', maker: 'Anthropic' },
        { id: 'acme/one', name: 'One', maker: 'Acme' },
        { id: 'acme/one-old', name: 'One', maker: 'Acme' }
      ]
    }
  ])
  await render()
  await click(row('Agent').querySelector('button')!)
  const items = [...document.querySelectorAll('[cmdk-item]')]
  expect(items.map(item => item.textContent)).toEqual([
    'Claude Opus 5.6Anthropic',
    'AOneacme/one',
    'AOneacme/one-old'
  ])
  // The icon of the maker, where there is one. The star is a button.
  const icons = (item: Element) =>
    [...item.querySelectorAll('svg')].filter(svg => !svg.closest('button'))
  expect(items.map(item => icons(item).length > 0)).toEqual([true, false, false])
})

test('every feature waits for a model until one is chosen', async () => {
  providers[0].connected = true
  models = [{ feature: 'agent' }, { feature: 'translations' }]
  await render()
  expect(row('Agent').textContent).toContain('Choose model')
  expect(row('Translations').textContent).toContain('Choose model')
})

test('a connected provider lists its models, or why it gave none', async () => {
  providers[0].connected = true
  Object.assign(providers[1], { connected: true, baseUrl: 'http://127.0.0.1:3425' })
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([
    {
      provider: 'openai',
      models: [
        { id: 'gpt-6-luna', name: 'GPT-6 Luna' },
        { id: 'gpt-6-sol', name: 'GPT-6 Sol' }
      ]
    },
    { provider: 'custom', models: [], error: 'fetch failed' }
  ])
  await render('providers')
  const names = () => [...container.querySelectorAll('li p[dir=auto]')].map(el => el.textContent)
  expect(names()).toEqual(['GPT-6 Luna', 'GPT-6 Sol'])

  const search = container.querySelector<HTMLInputElement>('input[type=search]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'sol')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(names()).toEqual(['GPT-6 Sol'])

  await click(button('Other (OpenAI-compatible)'))
  expect(text()).toContain('fetch failed')
  expect(text()).toContain('This provider reported no models.')
})

test('a server of your own needs an address but no key', async () => {
  const connect = vi.spyOn(AISettingsService, 'connect').mockResolvedValue(true as any)
  providers[0].connected = true
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([])
  await render('providers')
  await click(button('Add provider'))
  await submit()
  expect(text()).toContain('Enter the base URL')
  await fill('baseUrl', 'http://localhost:11434/v1')
  await submit()
  expect(connect.mock.calls[0].slice(0, 2)).toEqual(['team', 'custom'])
  expect(connect.mock.calls[0][2].baseUrl).toBe('http://localhost:11434/v1')
})

test('models can be turned off and reordered, and the picker follows', async () => {
  providers[0].connected = true
  models[0] = {
    feature: 'agent',
    provider: 'openai',
    modelId: 'gpt-6-luna',
    modelName: 'GPT-6 Luna'
  }
  const list = vi.spyOn(AISettingsService, 'models').mockResolvedValue([
    {
      provider: 'openai',
      models: [
        { id: 'gpt-6-luna', name: 'GPT-6 Luna' },
        { id: 'gpt-6-sol', name: 'GPT-6 Sol' },
        { id: 'gpt-6-terra', name: 'GPT-6 Terra' }
      ]
    }
  ])
  await render('providers')
  const names = () => [...container.querySelectorAll('li p[dir=auto]')].map(el => el.textContent)
  await click(labelled('Move GPT-6 Terra up'))
  expect(names()).toEqual(['GPT-6 Luna', 'GPT-6 Terra', 'GPT-6 Sol'])
  await click(container.querySelector('[role=switch][aria-label="GPT-6 Sol"]')!)
  await click(labelled('Add GPT-6 Terra to favorites'))

  await click(link('Default models'))
  // Kept in the browser, so the providers aren't asked again
  expect(list).toHaveBeenCalledTimes(1)
  await click(row('Agent').querySelector('button')!)
  const items = () => [...document.querySelectorAll('[cmdk-item]')].map(item => item.textContent)
  expect(labelled('Show models').textContent).toBe('Favorites')
  expect(items()).toEqual(['GPT-6 Terra'])
  await act(async () =>
    labelled('Show models').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
  )
  await click(
    [...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === 'OpenAI')!
  )
  expect(items()).toEqual(['GPT-6 Luna', 'GPT-6 Terra'])
})

test('each visit asks for the models that are still missing', async () => {
  providers[0].connected = true
  models[0] = {
    feature: 'agent',
    provider: 'openai',
    modelId: 'gpt-6-luna',
    modelName: 'GPT-6 Luna'
  }
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([])
  const dialog = () => document.querySelector('[role=dialog]')
  await render('providers')
  expect(dialog()!.textContent).toContain('Choose models')
  await click(button('Done'))
  // Not again on the other page of the settings
  await click(link('Default models'))
  expect(dialog()).toBeNull()

  // Nor once every feature has one
  await act(async () => root.unmount())
  root = createRoot(container)
  models = models.map(({ feature }) => ({ ...models[0], feature }))
  await render()
  expect(dialog()).toBeNull()
})

test('coming from the agent, adding a provider starts right away', async () => {
  await render('providers', { addProvider: true })
  expect(document.querySelector('[role=dialog]')!.textContent).toContain('Add provider')
  expect(document.querySelector('[role=dialog] input#apiKey')).not.toBeNull()
})

test('the server model covers translations only and still prompts for a workspace model', async () => {
  providers[0].connected = true
  models[0] = { feature: 'agent', provider: 'openai', modelId: 'gpt', modelName: 'Workspace GPT' }
  const legacyModel = { name: 'Server GPT', features: ['translations'] }
  vi.mocked(AISettingsService.get).mockResolvedValue({ providers, models, legacyModel })
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([])
  await render('providers')
  expect(container.textContent).toContain('OPENAI_API_KEY')
  expect(document.querySelector('[role=dialog]')!.textContent).toContain('Choose models')
  expect(row('Translations').querySelector('button')!.getAttribute('aria-label')).toBe(
    'Translations: Server GPT (Server)'
  )
  expect(row('Agent').textContent).not.toContain('Server')
  await click(button('Done'))
  await click(link('Default models'))
  expect(container.textContent).toContain('OPENAI_API_KEY')
  expect(row('Translations').textContent).toContain('Server GPT')
  expect(row('Translations').textContent).not.toContain('Choose model')
  models[1] = { ...models[0], feature: 'translations' }
  await click(link('Providers'))
  await click(link('Default models'))
  expect(row('Translations').textContent).toContain('Workspace GPT')
  expect(row('Translations').textContent).not.toContain('Server')
})

test('settings can be retried after a failed request', async () => {
  vi.mocked(AISettingsService.get).mockRejectedValueOnce(new Error('Network offline'))
  await render('providers')
  expect(text()).toContain('Network offline')
  expect(button('Add provider')).toBeUndefined()
  await click(button('Retry'))
  expect(button('Add provider')).toBeTruthy()
})

test('a failed model list offers a retry instead of empty results', async () => {
  providers[0].connected = true
  vi.spyOn(AISettingsService, 'models')
    .mockRejectedValueOnce(new Error('Network offline'))
    .mockResolvedValue([])
  await render()
  await click(row('Agent').querySelector('button')!)
  expect(text()).toContain('Network offline')
  expect(text()).not.toContain('No models found')
  await click(button('Retry'))
  expect(text()).not.toContain('Network offline')
  expect(text()).toContain('No models found')
})

async function editProvider(index: number) {
  const current = providers[index]
  Object.assign(current, { connected: true, hasApiKey: true })
  providers = [current]
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([])
  await render('providers', { withinAIAgent: true })
  await act(async () =>
    document
      .querySelector('button[aria-label$=" options"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  )
  await click(
    [...document.querySelectorAll('[role=menuitem]')].find(item => item.textContent === 'Edit')!
  )
  expect(document.querySelector('input#apiKey')?.getAttribute('placeholder')).toBe(
    'Leave empty to keep the current key'
  )
}

test('a provider with a saved key can be edited without entering it again', async () => {
  const connect = vi.spyOn(AISettingsService, 'connect').mockResolvedValue(true as any)
  await editProvider(0)
  expect(document.querySelector('[role=checkbox]')).toBeNull()
  await submit()
  expect(connect).toHaveBeenCalledWith('team', 'openai', { apiKey: undefined })
})

test('removing a custom key is explicit and ignores any replacement key', async () => {
  const connect = vi.spyOn(AISettingsService, 'connect').mockResolvedValue(true as any)
  const baseUrl = 'https://example.org/v1'
  providers[1].baseUrl = baseUrl
  await editProvider(1)
  await fill('apiKey', 'replacement')
  await click(document.querySelector('[role=checkbox]')!)
  expect(document.querySelector<HTMLInputElement>('input#apiKey')!.disabled).toBe(true)
  await submit()
  expect(connect).toHaveBeenCalledWith('team', 'custom', { baseUrl, clearApiKey: true })
})

test('known AI errors are localized without losing provider details', async () => {
  await i18n.changeLanguage('zh-cn')
  expect(translateAIError("This provider can't be reached right now")).toBe('暂时无法连接此服务商')
  expect(translateAIError('This chat is full. Please start a new one.')).toBe(
    '此对话已满，请新建对话。'
  )
  expect(
    translateAIError(
      'This is more than the model can read at once. Start a new chat or choose a model that can read more.'
    )
  ).toBe('内容超出了模型一次可读取的长度。请新建对话，或选择可读取更多内容的模型。')
  expect(translateAIError("This model didn't work: The provider answered with status 429")).toBe(
    '模型测试失败：服务商返回了状态码 429'
  )
  expect(translateAIError('Messages must be 1-10000 characters')).toBe(
    '消息长度须为 1 至 10000 个字符'
  )
  expect(translateAIError('GPT returned an error: quota exceeded')).toBe(
    'GPT 返回错误：quota exceeded'
  )
  expect(translateAIError('GPT Image 2 refused this image. Describe it differently.')).toBe(
    'GPT Image 2 拒绝生成这张图片，请换一种描述。'
  )
  expect(translateAIError('GPT Image 2 returned an error. Try again later.')).toBe(
    'GPT Image 2 返回错误，请稍后重试。'
  )
  expect(
    translateAIError(
      'One reply can make up to 8 images, and this one made 7. The user can ask for more in a new message.'
    )
  ).toBe('每次回复最多可生成 8 张图片。如需更多，请发送新消息。')
  expect(translateAIError('unrecognized provider message')).toBe('unrecognized provider message')
})
