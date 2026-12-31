// @vitest-environment jsdom
import type { FormRendererProps } from '@heyform-inc/form-renderer'
import { ActionEnum, ComparisonEnum, FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import PreviewModal, { BuilderPreview } from '../src/pages/form/Builder/PreviewModal'
import { type IState, StoreContext } from '../src/pages/form/Builder/store'
import { useAppStore, useFormStore, useWorkspaceStore } from '../src/store'
import type { FormFieldType, FormType, WorkspaceType } from '../src/types'

const rendererMounted = vi.fn()
vi.mock('@heyform-inc/form-renderer', async importOriginal => {
  const renderer = await importOriginal<typeof import('@heyform-inc/form-renderer')>()
  return {
    ...renderer,
    FormRenderer(props: FormRendererProps) {
      useEffect(() => {
        rendererMounted()
      }, [])
      return <renderer.FormRenderer {...props} />
    }
  }
})

const fields: FormFieldType[] = [
  { id: 'q1', kind: FieldKindEnum.SHORT_TEXT, title: 'First question', index: 1 },
  { id: 'q2', kind: FieldKindEnum.SHORT_TEXT, title: 'Second question', index: 2 },
  { id: 'q3', kind: FieldKindEnum.SHORT_TEXT, title: 'Third question', index: 3 },
  { id: 'e1', kind: FieldKindEnum.THANK_YOU, title: 'Thanks screen' }
]

let container: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  rendererMounted.mockClear()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, {
    heyform: { device: { mobile: false } },
    matchMedia: vi.fn().mockImplementation(query => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }))
  })
  useWorkspaceStore.setState({
    workspaces: [{ id: 'workspace', projects: [] } as unknown as WorkspaceType],
    currentWorkspaceId: 'workspace'
  })
  useFormStore
    .getState()
    .setForm({ id: 'form', settings: { active: true, locale: 'en' } } as FormType)
  useAppStore.setState({ modals: new Map() })
  useAppStore.getState().openModal('PreviewModal')

  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

async function openPreview(
  questions: FormFieldType[],
  currentField = questions[0],
  logics: IState['logics'] = []
) {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <StoreContext.Provider
          value={{
            state: { fields: questions, currentField, logics } as IState,
            dispatch: vi.fn()
          }}
        >
          <PreviewModal />
        </StoreContext.Provider>
      </MemoryRouter>
    )
  )

  return Array.from(document.querySelectorAll<HTMLButtonElement>('aside button'))
}

function expectActive(title: string) {
  expect(document.querySelector('.heyform-body-active h1')?.textContent).toBe(title)
  const selected = document.querySelectorAll('aside [aria-current="true"]')
  expect(selected).toHaveLength(1)
  expect(selected[0].textContent).toContain(title)
}

async function click(selector: string) {
  await act(async () => document.querySelector<HTMLButtonElement>(selector)!.click())
}

test('opens once at the selected question and keeps the draft through sidebar jumps', async () => {
  const buttons = await openPreview(fields, fields[1])
  expect(rendererMounted).toHaveBeenCalledTimes(1)
  expectActive('Second question')

  const input = document.querySelector<HTMLInputElement>('.heyform-body-active input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Draft')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => buttons[0].click())
  expectActive('First question')
  await act(async () => buttons[3].click())
  expectActive('Thanks screen')
  await act(async () => buttons[1].click())
  expectActive('Second question')
  expect(document.querySelector<HTMLInputElement>('.heyform-body-active input')!.value).toBe(
    'Draft'
  )
  expect(rendererMounted).toHaveBeenCalledTimes(1)
})

test('opens a branch-only question and jumps to a skipped group, its child and a second ending', async () => {
  const questions = [
    { ...fields[0], nextFieldId: 'q3' },
    fields[1],
    {
      id: 'group',
      kind: FieldKindEnum.GROUP,
      title: 'Details',
      properties: {
        fields: [{ ...fields[1], id: 'child', title: 'Child question' }]
      }
    },
    fields[2],
    fields[3],
    { ...fields[3], id: 'e2', title: 'Other ending' }
  ]
  const buttons = await openPreview(questions, fields[1], [
    {
      fieldId: 'q1',
      payloads: [
        {
          id: 'branch',
          condition: { comparison: ComparisonEnum.IS, expected: 'yes' },
          action: { kind: ActionEnum.NAVIGATE, fieldId: 'q2' }
        }
      ]
    }
  ])
  expectActive('Second question')

  for (const [index, title] of [
    'First question',
    'Second question',
    'Details',
    'Child question',
    'Third question',
    'Thanks screen',
    'Other ending'
  ].entries()) {
    await act(async () => buttons[index].click())
    expectActive(title)
  }
})

test('disables payment and empty groups and highlights the actual fallback on open', async () => {
  const payment = { id: 'payment', kind: FieldKindEnum.PAYMENT, title: 'Pay' }
  const buttons = await openPreview(
    [
      fields[0],
      payment,
      { id: 'empty', kind: FieldKindEnum.GROUP, title: 'Empty', properties: { fields: [] } }
    ],
    payment
  )
  expectActive('First question')
  expect(buttons).toHaveLength(3)
  for (const button of buttons.slice(1)) {
    expect(button.disabled).toBe(true)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.textContent).toContain('Unavailable in preview')
    await act(async () => button.click())
    expectActive('First question')
  }
})

test('follows welcome, next, previous and submission, including resubmission after a jump', async () => {
  const welcome = { id: 'intro', kind: FieldKindEnum.WELCOME, title: 'Welcome' }
  const buttons = await openPreview([welcome, ...fields], fields[1])
  await act(async () => buttons[0].click())
  expectActive('Welcome')
  await click('.heyform-body-active .heyform-submit-button')
  expectActive('First question')
  await click('.heyform-pagination-next')
  expectActive('Second question')
  await click('.heyform-pagination-previous')
  expectActive('First question')
  for (let attempt = 0; attempt < 2; attempt++) {
    await act(async () => buttons[3].click())
    expectActive('Third question')
    await click('.heyform-body-active .heyform-submit-button')
    expectActive('Thanks screen')
  }
})

test('clears the highlight on the default ending when the form has no custom ending', async () => {
  await openPreview([fields[0]])
  expectActive('First question')
  await click('.heyform-body-active .heyform-submit-button')
  expect(document.querySelector('.heyform-body-active .heyform-thank-you')).not.toBeNull()
  expect(document.querySelector('aside [aria-current]')).toBeNull()
})

test('inline BuilderPreview does not render the question sidebar', async () => {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <StoreContext.Provider
          value={{
            state: { fields, currentField: fields[1] } as IState,
            dispatch: vi.fn()
          }}
        >
          <BuilderPreview inline initialFieldId="q1" />
        </StoreContext.Provider>
      </MemoryRouter>
    )
  )

  expect(document.body.querySelector('aside')).toBeNull()
  expect(document.body.querySelector('.form-preview-renderer')?.textContent).toContain(
    'First question'
  )
})
