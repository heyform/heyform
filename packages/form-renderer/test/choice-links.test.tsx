// @vitest-environment jsdom
import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import * as Tooltip from '@radix-ui/react-tooltip'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { MultipleChoice } from '../src/blocks/MultipleChoice'
import { PictureChoice } from '../src/blocks/PictureChoice'
import { initI18n } from '../src/i18n'
import { type IState, StoreContext, StoreReducer } from '../src/store'

let container: HTMLDivElement
let root: Root
let latest: IState

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  ;(window as any).heyform = { device: { mobile: false } }
  initI18n()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

async function mount(kind: FieldKindEnum, openLinksInNewTab?: boolean, title = 'Terms') {
  const field: FormField = {
    id: 'terms',
    kind,
    title,
    properties: {
      allowMultiple: true,
      choices: [
        {
          id: 'a',
          label: 'I accept the terms',
          labelHTML: 'I accept the <a href="#terms" onclick="alert(1)">terms</a><img src="x">'
        },
        { id: 'b', label: '<a href="#no">Not a link</a>' }
      ]
    }
  }
  const next: FormField = { id: 'next', kind: FieldKindEnum.SHORT_TEXT, title: 'Next' }
  const initial = {
    instanceId: 'test',
    formId: 'choice-links',
    allFields: [field, next],
    fields: [field, next],
    thankYouFields: [],
    hiddenFields: [],
    jumpFieldIds: [],
    passedFieldIds: [],
    logics: [],
    values: {},
    scrollIndex: 0,
    isStarted: true,
    settings: { openLinksInNewTab },
    parameters: [],
    query: {},
    variables: {}
  } as unknown as IState
  const Question = kind === FieldKindEnum.PICTURE_CHOICE ? PictureChoice : MultipleChoice

  function App() {
    const [state, dispatch] = useReducer(StoreReducer, initial)
    latest = state

    return (
      <Tooltip.Provider>
        <StoreContext.Provider value={{ state, dispatch }}>
          <Question field={field as any} />
        </StoreContext.Provider>
      </Tooltip.Provider>
    )
  }

  await act(async () => root.render(<App />))
}

const selected = () => container.querySelectorAll('.heyform-radio-selected').length

for (const kind of [FieldKindEnum.MULTIPLE_CHOICE, FieldKindEnum.PICTURE_CHOICE]) {
  test(`${kind}: a link in an option can be followed without choosing it`, async () => {
    await mount(kind)

    const links = container.querySelectorAll('a')
    expect(links).toHaveLength(1)
    expect(links[0].outerHTML).toBe(
      '<a href="#terms" target="_blank" rel="noopener noreferrer">terms</a>'
    )
    expect(container.querySelectorAll('.heyform-radio-label')[1].textContent).toBe(
      '<a href="#no">Not a link</a>'
    )

    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    await act(async () => links[0].dispatchEvent(click))
    expect(click.defaultPrevented).toBe(false)
    expect(selected()).toBe(0)

    // The words around the link still choose the option
    await act(async () => links[0].parentElement!.click())
    expect(selected()).toBe(1)
  })
}

test('links always open in a new tab, whatever an older form set', async () => {
  for (const openLinksInNewTab of [undefined, false, true]) {
    await mount(FieldKindEnum.MULTIPLE_CHOICE, openLinksInNewTab)

    expect(container.querySelector('a')!.target).toBe('_blank')
    expect(container.querySelector('a')!.rel).toBe('noopener noreferrer')
  }
})

test('a link in a title keeps the query in its address', async () => {
  await mount(
    FieldKindEnum.MULTIPLE_CHOICE,
    undefined,
    'Read <a href="https://example.com/terms?a=1&amp;b=2">the terms</a>'
  )

  expect(container.querySelector<HTMLAnchorElement>('a[href^="https:"]')!.href).toBe(
    'https://example.com/terms?a=1&b=2'
  )
})

test('Enter on a focused link does not move the form on', async () => {
  await mount(FieldKindEnum.MULTIPLE_CHOICE)
  const enter = () => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })

  await act(async () => container.querySelector('a')!.dispatchEvent(enter()))
  expect(latest.scrollIndex).toBe(0)

  await act(async () => document.body.dispatchEvent(enter()))
  expect(latest.scrollIndex).toBe(1)
})
