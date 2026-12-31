// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { initFields } from '../src/pages/form/Builder/utils'

import i18n from '../src/i18n'
import PlaceholderSettings from '../src/pages/form/Builder/RightSidebar/Question/Placeholder'
import { IState, StoreContext, storeReducer } from '../src/pages/form/Builder/store'

let root: Root
let container: HTMLDivElement
// The field as the builder store currently holds it
let latest: any

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  await i18n.changeLanguage('en')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

async function mount(kind: FieldKindEnum) {
  const initial: IState = {
    formId: 'form',
    locale: 'en',
    version: 0,
    references: [],
    hiddenFields: [],
    activeTabName: 'design',
    variables: [],
    ...initFields([{ id: 'q', title: 'Question', kind, properties: { score: 1 } }], [])
  }

  function Builder() {
    const [state, dispatch] = useReducer(storeReducer, initial)
    latest = state.fields.find(row => row.id === 'q')

    return (
      <StoreContext.Provider value={{ state, dispatch }}>
        <PlaceholderSettings field={latest} />
      </StoreContext.Provider>
    )
  }

  await act(async () => root.render(<Builder />))
}

const input = () => container.querySelector('input')

// Types like a user: the browser reports the new value of the field, then fires an input event
async function type(value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!

  await act(async () => {
    setValue.call(input(), value)
    input()!.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

test.each([
  [FieldKindEnum.SHORT_TEXT, 'Your answer goes here'],
  [FieldKindEnum.LONG_TEXT, 'Your answer goes here'],
  [FieldKindEnum.NUMBER, 'Your answer goes here'],
  [FieldKindEnum.EMAIL, 'email@example.com'],
  [FieldKindEnum.URL, 'https://example.com']
])('%s offers a placeholder and hints at the default', async (kind, fallback) => {
  await mount(kind)

  expect(input()!.placeholder).toBe(fallback)
})

test('typing a placeholder stores it, and clearing it goes back to the default', async () => {
  await mount(FieldKindEnum.NUMBER)

  await type('e.g. 160')
  expect(latest.properties).toEqual({ score: 1, placeholder: 'e.g. 160' })

  await type('')
  expect(latest.properties.placeholder).toBeUndefined()
  expect(latest.properties.score).toBe(1)
})

test.each([FieldKindEnum.PHONE_NUMBER, FieldKindEnum.ADDRESS, FieldKindEnum.RATING])(
  '%s has no placeholder setting',
  async kind => {
    await mount(kind)

    expect(input()).toBeNull()
  }
)
