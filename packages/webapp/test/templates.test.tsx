// @vitest-environment jsdom
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { FormService } from '../src/services'
import { apollo } from '../src/utils'

import {
  CREATE_FORM_GQL,
  MOVE_FORM_TO_TRASH_GQL,
  UPDATE_FORM_HIDDEN_FIELDS_GQL,
  UPDATE_FORM_SCHEMAS_GQL,
  UPDATE_FORM_THEME_GQL,
  UPDATE_FORM_VARIABLES_GQL
} from '../src/consts'
import i18n from '../src/i18n'
import TemplatesModel from '../src/layouts/Workspace/TemplatesModel'
import type { TemplateType } from '../src/types'

vi.mock('@heyform-inc/form-renderer', async importOriginal => ({
  ...(await importOriginal<typeof import('@heyform-inc/form-renderer')>()),
  FormRenderer: ({ form }: { form: { fields: { title: string }[] } }) => (
    <div data-testid="template-preview">{form.fields.map(field => field.title).join(', ')}</div>
  )
}))

let container: HTMLDivElement
let root: Root
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  await i18n.changeLanguage('en')
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})
async function render() {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/workspace/w/project/p/']}>
        <Routes>
          <Route
            path="/workspace/:workspaceId/project/:projectId/"
            element={<TemplatesModel onBack={() => {}} />}
          />
          <Route path="/workspace/w/project/p/form/new-form/create" element={<div>Builder</div>} />
        </Routes>
      </MemoryRouter>
    )
  )
}
test('an empty library offers JSON import without empty category sections', async () => {
  vi.spyOn(FormService, 'templates').mockResolvedValue([])
  await render()
  expect(container.textContent).toContain('No templates available')
  expect(container.querySelectorAll('ul')).toHaveLength(0)
  expect(container.querySelector('input[type=file]')).not.toBeNull()
})

test('importing JSON creates a draft in the current project and opens the builder', async () => {
  vi.spyOn(FormService, 'templates').mockResolvedValue([])
  const mutate = vi
    .spyOn(apollo, 'mutate')
    .mockResolvedValueOnce('new-form')
    .mockResolvedValue(true)
  const data = {
    id: 'old-form',
    projectId: 'old-project',
    name: 'Survey',
    fields: [{ id: 'q', kind: 'short_text', title: ['Name'] }],
    settings: { active: true, locale: 'fr' },
    logics: [{ fieldId: 'q', payloads: [] }],
    hiddenFields: [{ id: 'source', name: 'Source' }],
    variables: [{ id: 'score', name: 'Score', kind: 'number', value: 0 }],
    themeSettings: {
      formId: 'old-form',
      theme: { backgroundColor: '#ffffff' },
      logo: 'https://example.org/logo.png'
    }
  }
  await render()
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { value: [new File([JSON.stringify(data)], 'form.json')] })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() => expect(mutate).toHaveBeenCalled())
  })

  expect(
    mutate.mock.calls.map(([options]) => [options.mutation, options.variables?.input])
  ).toEqual([
    [
      CREATE_FORM_GQL,
      { projectId: 'p', name: 'Survey', locale: 'fr', kind: 1, interactiveMode: 1 }
    ],
    [
      UPDATE_FORM_SCHEMAS_GQL,
      { formId: 'new-form', version: 0, drafts: data.fields, logics: data.logics }
    ],
    [UPDATE_FORM_HIDDEN_FIELDS_GQL, { formId: 'new-form', hiddenFields: data.hiddenFields }],
    [UPDATE_FORM_VARIABLES_GQL, { formId: 'new-form', variables: data.variables }],
    [
      UPDATE_FORM_THEME_GQL,
      { formId: 'new-form', theme: data.themeSettings.theme, logo: data.themeSettings.logo }
    ]
  ])
  expect(container.textContent).toBe('Builder')
})

test('invalid JSON and malformed form fields do not create a form', async () => {
  const mutate = vi.spyOn(apollo, 'mutate').mockRejectedValue(new Error('Unexpected mutation'))
  for (const json of [
    '{',
    'null',
    '{"name":"Survey","fields":[]}',
    '{"name":"Survey","fields":[{}]}'
  ]) {
    await expect(FormService.importFromJSON('p', json)).rejects.toThrow()
  }
  expect(mutate).not.toHaveBeenCalled()
})

test('a rejected draft moves only the new form to the trash', async () => {
  const mutate = vi
    .spyOn(apollo, 'mutate')
    .mockResolvedValueOnce('new-form')
    .mockRejectedValueOnce(new Error('Invalid draft'))
    .mockResolvedValue(true)
  const json = JSON.stringify({
    id: 'old-form',
    name: 'Survey',
    fields: [{ id: 'q', kind: 'short_text' }]
  })
  await expect(FormService.importFromJSON('p', json)).rejects.toThrow('Invalid draft')
  expect(mutate).toHaveBeenLastCalledWith({
    mutation: MOVE_FORM_TO_TRASH_GQL,
    variables: { input: { formId: 'new-form' } }
  })
})

test('available templates appear as accessible cards under their populated category', async () => {
  vi.spyOn(FormService, 'templates').mockResolvedValue([
    { id: 'survey', name: 'Market Research Survey', category: 'Survey' } as TemplateType
  ])
  await render()
  expect(container.querySelector('h3')?.textContent).toBe('Survey')
  expect(container.querySelector('li button')?.textContent).toContain('Market Research Survey')
  expect(container.textContent).not.toContain('Lead Generation')
  expect(container.textContent).not.toContain('No templates available')
})

test('selecting a summary fetches full content and creates a form using the same template ID', async () => {
  vi.spyOn(FormService, 'templates').mockResolvedValue([
    { id: 'survey', name: 'Product Survey Form', category: 'Survey' } as TemplateType
  ])
  vi.spyOn(FormService, 'templateDetail').mockResolvedValue({
    id: 'survey',
    fields: [{ id: 'name', kind: 'short_text', title: 'Full Name' }]
  })
  vi.spyOn(FormService, 'useTemplate').mockResolvedValue('new-form')
  await render()
  await act(async () => container.querySelector<HTMLButtonElement>('li button')!.click())
  expect(FormService.templateDetail).toHaveBeenCalledWith('survey')
  expect(container.querySelector('[data-testid="template-preview"]')?.textContent).toBe('Full Name')
  const useButton = Array.from(container.querySelectorAll('button')).find(
    button => button.textContent === i18n.t('form.template.use')
  )!
  await act(async () => useButton.click())
  expect(FormService.useTemplate).toHaveBeenCalledWith({ projectId: 'p', templateId: 'survey' })
})

test('Arabic shows translated categories and titles and retains new catalog names', async () => {
  await i18n.changeLanguage('ar')
  vi.spyOn(FormService, 'templates').mockResolvedValue([
    { id: 'award', name: 'Award Nomination Form Template', category: 'Other' } as TemplateType,
    { id: 'new', name: 'New catalog entry', category: 'Future category' } as TemplateType
  ])
  await render()
  await act(async () => {
    await vi.dynamicImportSettled()
  })
  expect(container.textContent).toContain('أخرى')
  expect(container.textContent).toContain('نموذج الترشيح لجائزة')
  expect(container.textContent).toContain('New catalog entry')
  expect(container.textContent).toContain('Future category')
})
