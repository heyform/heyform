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

async function render(serverModelId?: string) {
  vi.spyOn(AISettingsService, 'get').mockImplementation(async () => ({
    providers: structuredClone(providers),
    models: structuredClone(models),
    serverModelId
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
    { provider: 'openai', models: [{ id: 'gpt-6-luna', name: 'gpt-6-luna' }] }
  ])
  const select = vi
    .spyOn(AISettingsService, 'select')
    .mockRejectedValueOnce(new Error('Quota exceeded'))
    .mockImplementationOnce(async () => {
      Object.assign(models[0], { provider: 'openai', modelId: 'gpt-6-luna' })
    })

  await render()
  expect(text()).toContain('Connect a provider below')
  expect(button('Choose model')).toBeUndefined()

  await click(button('Connect'))
  await submit()
  expect(text()).toContain('Enter an API key')
  expect(connect).not.toHaveBeenCalled()
  await fill('apiKey', 'sk-key')
  await submit()
  expect(connect).toHaveBeenCalledWith('team', 'openai', { apiKey: 'sk-key' })

  const item = () => document.querySelector('[cmdk-item]')!
  expect(item().textContent).toBe('gpt-6-luna')
  await click(item())
  expect(text()).toContain('Quota exceeded')
  await click(item())
  expect(select).toHaveBeenLastCalledWith('team', 'default', 'openai', 'gpt-6-luna')
  expect(container.textContent).toContain('gpt-6-luna (OpenAI)')
  expect(button('Change model')).toBeDefined()
})

test('shows a provider whose models fail to load next to the others', async () => {
  providers = [
    provider('openai', 'OpenAI', { connected: true }),
    provider('mistral', 'Mistral', { connected: true })
  ]
  models[0] = { feature: 'default', provider: 'openai', modelId: 'gpt-6-luna' }
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([
    { provider: 'openai', models: [{ id: 'gpt-6-luna', name: 'gpt-6-luna' }] },
    { provider: 'mistral', models: [], error: 'Invalid API Key' }
  ])
  await render()
  await click(button('Change model'))
  expect(document.querySelectorAll('[cmdk-item]')).toHaveLength(1)
  expect(text()).toContain('Invalid API Key')
})

test('a feature can have its own model and go back to the default', async () => {
  providers[0].connected = true
  models[0] = { feature: 'default', provider: 'openai', modelId: 'gpt-6-luna' }
  vi.spyOn(AISettingsService, 'models').mockResolvedValue([
    { provider: 'openai', models: ['gpt-6-luna', 'gpt-6.2-sol'].map(id => ({ id, name: id })) }
  ])
  const select = vi.spyOn(AISettingsService, 'select').mockImplementation(async () => {
    models[2] = { feature: 'translations', provider: 'openai', modelId: 'gpt-6.2-sol' }
  })
  const reset = vi.spyOn(AISettingsService, 'reset').mockImplementation(async () => {
    models[2] = { feature: 'translations' }
  })
  await render()
  const row = () => [...container.querySelectorAll('li')][2]
  const items = () => [...document.querySelectorAll('[cmdk-item]')]
  expect(row().textContent).toContain('TranslationsSame as the default')

  await click(button('Choose model', row()))
  expect(items().map(item => item.textContent)).toEqual([
    'Same as the default',
    'gpt-6-luna',
    'gpt-6.2-sol'
  ])
  await click(items()[2])
  expect(select).toHaveBeenCalledWith('team', 'translations', 'openai', 'gpt-6.2-sol')
  expect(row().textContent).toContain('gpt-6.2-sol (OpenAI)')

  await click(button('Change model', row()))
  await click(items()[0])
  expect(reset).toHaveBeenCalledWith('team', 'translations')
  expect(row().textContent).toContain('Same as the default')
})

test('names the model set on the server until one is chosen', async () => {
  await render('gpt-6-luna')
  expect(text()).toContain('Using gpt-6-luna, set up on this server')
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
