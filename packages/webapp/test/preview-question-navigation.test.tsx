// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import PreviewModal, { BuilderPreview } from '../src/pages/form/Builder/PreviewModal'
import { type IState, StoreContext } from '../src/pages/form/Builder/store'
import { useAppStore, useFormStore, useWorkspaceStore } from '../src/store'
import type { FormFieldType, FormType, WorkspaceType } from '../src/types'

const fields: FormFieldType[] = [
  { id: 'q1', kind: FieldKindEnum.SHORT_TEXT, title: 'First question', index: 1 },
  { id: 'q2', kind: FieldKindEnum.SHORT_TEXT, title: 'Second question', index: 2 },
  { id: 'q3', kind: FieldKindEnum.SHORT_TEXT, title: 'Third question', index: 3 },
  { id: 'e1', kind: FieldKindEnum.THANK_YOU, title: 'Thanks screen' }
]

let container: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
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

test('opens PreviewModal at the currently selected question and allows jumping via sidebar', async () => {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <StoreContext.Provider
          value={{
            state: { fields, currentField: fields[1] } as IState,
            dispatch: vi.fn()
          }}
        >
          <PreviewModal />
        </StoreContext.Provider>
      </MemoryRouter>
    )
  )

  const sidebar = document.body.querySelector('aside')
  expect(sidebar).not.toBeNull()

  const buttons = Array.from(sidebar!.querySelectorAll('button'))
  expect(buttons).toHaveLength(4)
  expect(buttons[1].getAttribute('aria-current')).toBe('true')

  const renderer = document.body.querySelector('.form-preview-renderer')
  expect(renderer?.textContent).toContain('Second question')

  await act(async () => {
    buttons[0].click()
  })

  expect(buttons[0].getAttribute('aria-current')).toBe('true')
  expect(buttons[1].getAttribute('aria-current')).toBeNull()
  expect(renderer?.textContent).toContain('First question')

  await act(async () => {
    buttons[3].click()
  })

  expect(buttons[3].getAttribute('aria-current')).toBe('true')
  expect(renderer?.textContent).toContain('Thanks screen')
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
