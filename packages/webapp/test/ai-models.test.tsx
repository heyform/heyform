// @vitest-environment jsdom
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AISettingsService } from '../src/services'

import i18n from '../src/i18n'
import WorkspaceAIModels from '../src/pages/workspace/Settings/AIModels'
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
  providers = [
    provider('openai', 'OpenAI'),
    provider('custom', 'OpenAI-compatible', { needsBaseUrl: true, keyUrl: undefined })
  ]
  models = [{ feature: 'default' }, { feature: 'forms' }, { feature: 'translations' }]
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

async function render(serverModelName?: string) {
  vi.spyOn(AISettingsService, 'get').mockImplementation(async () => ({
    providers: structuredClone(providers),
    models: structuredClone(models),
    serverModelName
  }))
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/workspace/team/settings']}>
        <Routes>
          <Route path="/workspace/:workspaceId/settings" element={<WorkspaceAIModels />} />
        </Routes>
      </MemoryRouter>
    )
  )
}

const text = () => document.body.textContent
const button = (label: string, parent: ParentNode = document) =>
  [...parent.querySelectorAll('button')].find(row => row.textContent === label)!
const row = (label: string) =>
  [...container.querySelectorAll('li')].find(li => li.querySelector('h3')?.textContent === label)!
const click = (element: Element) =>
  act(async () => element.dispatchEvent(new MouseEvent('click', { bubbles: true })))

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

test('connects a provider and goes on to choosing a model', async () => {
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
  expect(text()).toContain('Connect a provider below')
  expect(row('Default model')).toBeUndefined()

  await click(button('Connect'))
  await submit()
  expect(text()).toContain('Enter an API key')
  expect(connect).not.toHaveBeenCalled()
  await fill('apiKey', 'sk-key')
  await submit()
  expect(connect).toHaveBeenCalledWith('team', 'openai', { apiKey: 'sk-key' })

  const item = () => document.querySelector('[cmdk-item]')!
  expect(item().textContent).toBe('GPT-6 Luna')
  await click(item())
  expect(text()).toContain('Quota exceeded')
  await click(item())
  expect(select).toHaveBeenLastCalledWith('team', 'default', 'openai', 'gpt-6-luna')
  expect(row('Default model').textContent).toContain('GPT-6 Luna')
  expect(row('Translations').textContent).toContain('GPT-6 LunaDefault')
})

test('shows a provider whose models fail to load next to the others', async () => {
  providers = [
    provider('openai', 'OpenAI', { connected: true }),
    provider('mistral', 'Mistral', { connected: true })
  ]
  models[0] = {
    feature: 'default',
    provider: 'openai',
    modelId: 'gpt-6-luna',
    modelName: 'GPT-6 Luna'
  }
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([
    { provider: 'openai', models: [{ id: 'gpt-6-luna', name: 'GPT-6 Luna' }] },
    { provider: 'mistral', models: [], error: 'Invalid API Key' }
  ])
  await render()
  await click(row('Default model').querySelector('button')!)
  expect(document.querySelectorAll('[cmdk-item]')).toHaveLength(1)
  expect(text()).toContain('Invalid API Key')
})

test('a feature can have its own model and go back to the default', async () => {
  providers[0].connected = true
  models[0] = {
    feature: 'default',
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
    models[2] = {
      feature: 'translations',
      provider: 'openai',
      modelId: 'gpt-6.2-sol',
      modelName: 'GPT-6.2 Sol'
    }
  })
  const reset = vi.spyOn(AISettingsService, 'reset').mockImplementation(async () => {
    models[2] = { feature: 'translations' }
  })
  await render()
  const open = () => click(row('Translations').querySelector('button')!)
  const items = () => [...document.querySelectorAll('[cmdk-item]')]
  expect(row('Translations').textContent).toContain('GPT-6 LunaDefault')

  await open()
  expect(items().map(item => item.textContent)).toEqual([
    'Same as the defaultGPT-6 Luna',
    'GPT-6 Luna',
    'GPT-6.2 Sol'
  ])
  await click(items()[2])
  expect(select).toHaveBeenCalledWith('team', 'translations', 'openai', 'gpt-6.2-sol')
  expect(row('Translations').textContent).toContain('GPT-6.2 Sol')

  await open()
  await click(items()[0])
  expect(reset).toHaveBeenCalledWith('team', 'translations')
  expect(row('Translations').textContent).toContain('GPT-6 LunaDefault')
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
  await click(row('Default model').querySelector('button')!)
  const items = [...document.querySelectorAll('[cmdk-item]')]
  expect(items.map(item => item.textContent)).toEqual([
    'Claude Opus 5.6Anthropic',
    'AOneacme/one',
    'AOneacme/one-old'
  ])
  expect(items.map(item => !!item.querySelector('svg'))).toEqual([true, false, false])
})

test('the agent stays off until a model is chosen, even with one on the server', async () => {
  providers[0].connected = true
  models = [{ feature: 'default' }, { feature: 'agent' }, { feature: 'forms' }]
  await render('GPT-6 Luna')
  expect(row('Agent').textContent).toContain('Choose model')
  expect(row('Creating forms').textContent).toContain('GPT-6 LunaDefault')
})

test('names the model set on the server until one is chosen', async () => {
  await render('GPT-6 Luna')
  expect(text()).toContain('Using GPT-6 Luna, set up on this server')
})

test('a server of your own needs an address but no key', async () => {
  const connect = vi.spyOn(AISettingsService, 'connect').mockResolvedValue(true as any)
  await render()
  await click([...container.querySelectorAll('li button')].at(-1)!)
  await submit()
  expect(text()).toContain('Enter the base URL')
  await fill('baseUrl', 'http://localhost:11434/v1')
  await submit()
  expect(connect.mock.calls[0].slice(0, 2)).toEqual(['team', 'custom'])
  expect(connect.mock.calls[0][2].baseUrl).toBe('http://localhost:11434/v1')
})
