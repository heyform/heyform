// @vitest-environment jsdom
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AISettingsService } from '../src/services'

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
  models = [{ feature: 'agent' }, { feature: 'forms' }, { feature: 'translations' }]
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
  vi.spyOn(AISettingsService, 'get').mockImplementation(async () => ({
    providers: structuredClone(providers),
    models: structuredClone(models)
  }))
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
  expect(row('Creating forms').textContent).toContain('Choose model')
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
    models[2] = {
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
  models = [{ feature: 'agent' }, { feature: 'forms' }, { feature: 'translations' }]
  await render()
  expect(row('Agent').textContent).toContain('Choose model')
  expect(row('Creating forms').textContent).toContain('Choose model')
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
