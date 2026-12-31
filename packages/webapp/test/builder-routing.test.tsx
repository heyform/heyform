// @vitest-environment jsdom
import {
  ActionEnum,
  ComparisonEnum,
  FieldKindEnum,
  LogicPayload
} from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { Root, createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { initFields } from '../src/pages/form/Builder/utils'
import { FormService } from '../src/services'
import { OTHER_CHOICE_ID } from '@heyform-inc/answer-utils'

import i18n from '../src/i18n'
import { Builder as FormBuilder } from '../src/pages/form/Builder'
import LogicModal from '../src/pages/form/Builder/LogicModal'
import Action from '../src/pages/form/Builder/LogicModal/Action'
import BuilderSync from '../src/pages/form/Builder/Sync'
import { IState, StoreContext, storeReducer } from '../src/pages/form/Builder/store'
import { useAppStore, useFormStore } from '../src/store'

// Only the API boundary is mocked; dialog, form controls, stores, reducer and save queue are real.
vi.mock('@/services', () => ({
  FormService: { updateFormSchemas: vi.fn(), updateTheme: vi.fn() }
}))

let root: Root
let container: HTMLDivElement
const calculation: LogicPayload = {
  id: 'score-rule',
  condition: { comparison: ComparisonEnum.IS, expected: 'motion' },
  action: { kind: ActionEnum.CALCULATE, variable: 'score', operator: 'add', value: 1 }
} as LogicPayload

beforeEach(async () => {
  vi.useFakeTimers()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(Element.prototype, { scrollIntoView: () => {} })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  await i18n.changeLanguage('en')
  useAppStore.setState({ modals: new Map() })
  useFormStore.setState({ form: { id: 'form', version: 1 } as any })
  vi.mocked(FormService.updateFormSchemas)
    .mockReset()
    .mockImplementation(async input => ({
      drafts: input.drafts,
      version: input.version + 1,
      canPublish: true
    }))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function mount({ allowOther = false, allowMultiple = false } = {}) {
  const initial: IState = {
    formId: 'form',
    locale: 'en',
    version: 0,
    references: [],
    hiddenFields: [],
    activeTabName: 'logic',
    variables: [{ id: 'score', name: 'Score', kind: 'number', value: 0 }],
    ...initFields(
      [
        {
          id: 'role',
          title: 'Role',
          kind: FieldKindEnum.MULTIPLE_CHOICE,
          properties: {
            allowOther,
            allowMultiple,
            choices: [
              { id: 'motion', label: 'Motion' },
              { id: 'producer', label: 'Producer' }
            ]
          }
        },
        { id: 'motion-q', title: 'Motion work', kind: FieldKindEnum.SHORT_TEXT },
        { id: 'producer-q', title: 'Producer work', kind: FieldKindEnum.SHORT_TEXT },
        { id: 'end', title: 'Thanks', kind: FieldKindEnum.THANK_YOU }
      ],
      [{ fieldId: 'role', payloads: [calculation] }]
    )
  }
  function Builder() {
    const [state, dispatch] = useReducer(storeReducer, initial)
    return (
      <StoreContext.Provider value={{ state, dispatch }}>
        <BuilderSync />
        <button onClick={() => useAppStore.getState().openModal('LogicModal')}>Edit routing</button>
        <button
          onClick={() =>
            dispatch({ type: 'setNextField', payload: { fieldId: 'motion-q', nextFieldId: 'end' } })
          }
        >
          Connect Motion to ending
        </button>
        <button
          onClick={() => dispatch({ type: 'setNextField', payload: { fieldId: 'motion-q' } })}
        >
          Restore Motion form order
        </button>
        <LogicModal />
      </StoreContext.Provider>
    )
  }
  await act(async () =>
    root.render(
      <MemoryRouter>
        <Builder />
      </MemoryRouter>
    )
  )
}

async function click(text: string) {
  const button = Array.from(document.querySelectorAll('button')).find(b => b.textContent === text)
  expect(button, `button "${text}" exists`).toBeTruthy()
  await act(async () => {
    if (button!.getAttribute('role') === 'tab') {
      button!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    } else {
      button!.click()
    }
  })
}

async function flushSave() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2_000)
  })
}

async function toggleBranching() {
  await act(async () => document.querySelector<HTMLButtonElement>('[role="switch"]')!.click())
}

async function choose(id: string, destination: string) {
  const select = document.querySelector<HTMLSelectElement>(
    `[data-name="destinations,${id}"] select`
  )!
  expect(select).toBeTruthy()
  await act(async () => {
    select.value = destination
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

test('adds a second choice to an existing equality condition when multiple answers are allowed', async () => {
  await mount({ allowMultiple: true })
  await click('Edit routing')
  const trigger = document.querySelector<HTMLElement>('.rule-condition [aria-haspopup="dialog"]')
  expect(trigger?.textContent).toContain('Motion')
  await act(async () => trigger!.click())
  await act(async () =>
    document.querySelector<HTMLElement>('[cmdk-item][data-value="producer"]')!.click()
  )
  await click('Save changes')
  await flushSave()
  const saved = vi.mocked(FormService.updateFormSchemas).mock.calls.at(-1)![0]
  expect(saved.logics![0].payloads[0].condition).toEqual({
    comparison: 'is',
    expected: ['motion', 'producer']
  })
})

test('switching to Calculate sends the default operator as a string', async () => {
  const onChange = vi.fn()
  const field = { id: 'role', kind: FieldKindEnum.MULTIPLE_CHOICE, title: 'Role' }
  await act(async () =>
    root.render(
      <Action
        currentField={field}
        fields={[field]}
        variables={[{ id: 'score', name: 'Score', kind: 'number', value: 0 }]}
        value={{ kind: ActionEnum.NAVIGATE, fieldId: 'end' }}
        onChange={onChange}
      />
    )
  )
  async function enter(target: HTMLElement) {
    await act(async () => {
      target.focus()
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
  }
  await enter(container.querySelector<HTMLElement>('[role="combobox"]')!)
  const calculate = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
    option => option.textContent === 'Calculate'
  )
  await enter(calculate!)
  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({ kind: ActionEnum.CALCULATE, variable: 'score', operator: 'addition' })
  )
})

test('enables, saves, reopens and disables answer branching without losing calculation rules', async () => {
  await mount()
  await click('Edit routing')
  await toggleBranching()
  await choose('motion', 'motion-q')
  await choose('producer', 'producer-q')
  await click('Save changes')
  await flushSave()

  const saved = vi.mocked(FormService.updateFormSchemas).mock.calls.at(-1)![0]
  expect(saved.drafts.find(f => f.id === 'role')!.validations.required).toBe(true)
  expect(saved.logics).toEqual([
    {
      fieldId: 'role',
      branchByAnswer: true,
      payloads: [
        {
          id: expect.any(String),
          condition: { comparison: 'is', expected: 'motion' },
          action: { kind: 'navigate', fieldId: 'motion-q' }
        },
        {
          id: expect.any(String),
          condition: { comparison: 'is', expected: 'producer' },
          action: { kind: 'navigate', fieldId: 'producer-q' }
        },
        calculation
      ]
    }
  ])

  await click('Edit routing')
  expect(document.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('true')
  expect(
    document.querySelector<HTMLSelectElement>('[data-name="destinations,motion"] select')!.value
  ).toBe('motion-q')
  expect(
    document.querySelector<HTMLSelectElement>('[data-name="destinations,producer"] select')!.value
  ).toBe('producer-q')
  await toggleBranching()
  await click('Save changes')
  await flushSave()
  const disabled = vi.mocked(FormService.updateFormSchemas).mock.calls.at(-1)![0]
  expect(disabled.logics![0].branchByAnswer).toBeUndefined()
  expect(disabled.logics![0].payloads).toEqual(saved.logics![0].payloads)
})

test('gives "Other" its own required destination when branching', async () => {
  await mount({ allowOther: true })
  await click('Edit routing')
  await toggleBranching()
  expect(document.body.textContent).not.toContain('Turn off multiple selection')
  await choose('motion', 'motion-q')
  await choose('producer', 'producer-q')
  await click('Save changes')
  await flushSave()

  // Without a destination for "Other" the dialog stays open and nothing is saved.
  expect(FormService.updateFormSchemas).not.toHaveBeenCalled()
  expect(document.body.textContent).toContain('Choose where this answer goes')

  await choose(OTHER_CHOICE_ID, 'end')
  await click('Save changes')
  await flushSave()

  const saved = vi.mocked(FormService.updateFormSchemas).mock.calls.at(-1)![0]
  expect(saved.logics![0].payloads.map(p => [p.condition, p.action])).toEqual([
    [
      { comparison: 'is', expected: 'motion' },
      { kind: 'navigate', fieldId: 'motion-q' }
    ],
    [
      { comparison: 'is', expected: 'producer' },
      { kind: 'navigate', fieldId: 'producer-q' }
    ],
    [
      { comparison: 'is', expected: OTHER_CHOICE_ID },
      { kind: 'navigate', fieldId: 'end' }
    ],
    [calculation.condition, calculation.action]
  ])
})

test('keeps autosave active in the production Logic Flow tab and persists its connection', async () => {
  let finishTheme!: () => void
  vi.mocked(FormService.updateTheme).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finishTheme = () => resolve({})
      })
  )
  let finishSchema!: () => void
  vi.mocked(FormService.updateFormSchemas).mockImplementationOnce(
    input =>
      new Promise(resolve => {
        finishSchema = () =>
          resolve({ drafts: input.drafts, version: input.version + 1, canPublish: true })
      })
  )
  Object.assign(window, {
    heyform: { device: { mobile: false }, enableGoogleFonts: false },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  })
  const form = {
    id: 'form',
    name: 'Routing test',
    version: 1,
    settings: { locale: 'en' },
    themeSettings: {},
    drafts: [
      { id: 'a', title: ['First'], kind: FieldKindEnum.SHORT_TEXT },
      { id: 'b', title: ['Second'], kind: FieldKindEnum.SHORT_TEXT },
      { id: 'end', title: ['Thanks'], kind: FieldKindEnum.THANK_YOU }
    ],
    logics: []
  }
  useFormStore.getState().setForm(form as any)
  await act(async () =>
    root.render(
      <MemoryRouter>
        <FormBuilder form={form as any} />
      </MemoryRouter>
    )
  )
  async function selectView(label: string) {
    const button = container.querySelector<HTMLButtonElement>(`nav button[aria-label="${label}"]`)!
    await act(async () => button.click())
    expect(button.getAttribute('aria-current')).toBe('page')
  }

  expect(container.querySelector('[aria-label="Collapse questions"]')).toBeNull()
  const status = () => container.querySelector('[role="status"]')?.textContent
  expect(status()).toBe('')
  await selectView('Design')
  const rail = container.querySelector('main nav')!
  expect(rail.nextElementSibling).toBe(container.querySelector('aside'))
  expect(container.querySelector('.builder-sidebar')).toBeNull()
  expect(container.querySelector('aside')?.textContent).toContain('Preset themes')
  await act(async () => container.querySelector<HTMLElement>('aside ul li')!.click())
  expect(FormService.updateTheme).toHaveBeenCalledOnce()
  expect(status()).toBe('Saving changes…')
  await selectView('Logic')
  expect(rail.nextElementSibling).toBe(container.querySelector('aside'))
  expect(document.querySelector('.logic-flow')).toBeTruthy()
  await act(async () =>
    document.querySelector<HTMLElement>('.react-flow__node[data-id="a"]')!.click()
  )
  const destination = document.querySelector<HTMLSelectElement>('[data-name="nextFieldId"] select')!
  expect(destination).toBeTruthy()
  await act(async () => {
    destination.value = 'end'
    destination.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await click('Save changes')
  await flushSave()
  await act(async () => finishTheme())
  expect(status()).toBe('Saving changes…')
  await act(async () => finishSchema())
  expect(status()).toBe('')
  expect(
    vi
      .mocked(FormService.updateFormSchemas)
      .mock.calls.at(-1)![0]
      .drafts.find(f => f.id === 'a')!.nextFieldId
  ).toBe('end')
  await selectView('Questions')
  expect(rail.nextElementSibling).toBe(container.querySelector('.builder-sidebar'))
  expect(container.querySelector('main')?.lastElementChild).toBe(container.querySelector('aside'))
  expect(container.querySelector('aside h2')?.textContent).toBe('Question')
  expect(document.querySelector('.logic-flow')).toBeNull()
})

test('finishes pending routing edits after leaving the builder, using the saved version', async () => {
  let finishFirstSave!: (value: any) => void
  vi.mocked(FormService.updateFormSchemas).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finishFirstSave = resolve
      })
  )
  await mount()
  await click('Connect Motion to ending')
  expect(FormService.updateFormSchemas).toHaveBeenCalledTimes(1)
  expect(
    vi.mocked(FormService.updateFormSchemas).mock.calls[0][0].drafts.find(f => f.id === 'motion-q')!
      .nextFieldId
  ).toBe('end')
  await click('Restore Motion form order')
  await act(async () => root.render(null))
  useFormStore.setState({ form: { id: 'another-form', version: 99 } as any })
  await act(async () => finishFirstSave({ version: 2, canPublish: true }))

  expect(FormService.updateFormSchemas).toHaveBeenCalledTimes(2)
  const finalSave = vi.mocked(FormService.updateFormSchemas).mock.calls[1][0]
  expect(useFormStore.getState().form!.id).toBe('another-form')
  expect(useFormStore.getState().form!.version).toBe(99)
  expect(finalSave.version).toBe(2)
  expect(finalSave.drafts.find(f => f.id === 'motion-q')!.nextFieldId).toBeUndefined()
})

test.each([1, 3])(
  'uses the latest version when the same form is reopened at version %i during a save',
  async reopenedVersion => {
    let finishFirstSave!: (value: any) => void
    vi.mocked(FormService.updateFormSchemas).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finishFirstSave = resolve
        })
    )
    await mount()
    await click('Connect Motion to ending')
    await act(async () => root.render(null))
    await mount()
    await act(async () =>
      useFormStore.setState({ form: { id: 'form', version: reopenedVersion } as any })
    )
    await act(async () => finishFirstSave({ version: 2, canPublish: true }))
    expect(useFormStore.getState().form!.version).toBe(Math.max(2, reopenedVersion))
    await click('Connect Motion to ending')

    expect(FormService.updateFormSchemas).toHaveBeenCalledTimes(2)
    expect(vi.mocked(FormService.updateFormSchemas).mock.calls[1][0].version).toBe(
      Math.max(2, reopenedVersion)
    )
  }
)

test('attempts the latest pending edit once if the active save fails after leaving', async () => {
  let failFirstSave!: (reason: Error) => void
  vi.mocked(FormService.updateFormSchemas)
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failFirstSave = reject
        })
    )
    .mockRejectedValueOnce(new Error('Still offline'))
  await mount()
  await click('Connect Motion to ending')
  await click('Restore Motion form order')
  await act(async () => root.render(null))
  await act(async () => failFirstSave(new Error('Offline')))

  expect(FormService.updateFormSchemas).toHaveBeenCalledTimes(2)
  const latest = vi.mocked(FormService.updateFormSchemas).mock.calls[1][0]
  expect(latest.version).toBe(1)
  expect(latest.drafts.find(f => f.id === 'motion-q')!.nextFieldId).toBeUndefined()
})
