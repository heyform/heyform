// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { getTranslationSections } from '../src/pages/form/Builder/Translations/utils'
import { initFields } from '../src/pages/form/Builder/utils'

import i18n from '../src/i18n'
import { MultipleChoice } from '../src/pages/form/Builder/Compose/Blocks/MultipleChoice'
import { PictureChoice } from '../src/pages/form/Builder/Compose/Blocks/PictureChoice'
import { IState, StoreContext, storeReducer } from '../src/pages/form/Builder/store'

vi.mock('../src/pages/form/Builder/Compose/Blocks/Block', () => ({
  Block: ({ children }: { children: React.ReactNode }) => <section>{children}</section>
}))
vi.mock('@/components', async original => ({
  ...(await original<Record<string, unknown>>()),
  ImagePicker: () => null
}))

const LINKED = 'Read the <a href="https://example.com">terms</a>'

let root: Root
let container: HTMLDivElement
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
    ...initFields(
      [
        {
          id: 'q',
          title: 'Terms',
          kind,
          properties: {
            choices: [
              { id: 'a', label: 'Read the terms', labelHTML: LINKED, limit: 2 },
              { id: 'b', label: 'x <b> & y' }
            ]
          }
        },
        { id: 'end', title: 'Thanks', kind: FieldKindEnum.THANK_YOU }
      ],
      []
    )
  }
  const Question = kind === FieldKindEnum.PICTURE_CHOICE ? PictureChoice : MultipleChoice

  function Builder() {
    const [state, dispatch] = useReducer(storeReducer, initial)
    latest = state.fields.find(row => row.id === 'q')

    return (
      <StoreContext.Provider value={{ state, dispatch }}>
        <Question field={latest} locale="en" />
      </StoreContext.Provider>
    )
  }

  await act(async () => root.render(<Builder />))
}

const editors = () => Array.from(container.querySelectorAll<HTMLElement>('[role="textbox"]'))
const choices = () => latest.properties.choices

async function edit(index: number, html: string) {
  await act(async () => {
    editors()[index].innerHTML = html
    editors()[index].dispatchEvent(new Event('input', { bubbles: true }))
  })
}

for (const kind of [FieldKindEnum.MULTIPLE_CHOICE, FieldKindEnum.PICTURE_CHOICE]) {
  test(`${kind}: options are edited with their links`, async () => {
    await mount(kind)
    expect(editors().map(editor => editor.innerHTML)).toEqual([LINKED, 'x &lt;b&gt; &amp; y'])

    // Consecutive edits to different options both land at once
    await edit(0, 'Read our&nbsp;')
    await edit(1, 'See <a href="https://b.co">B</a>')
    expect(choices()).toEqual([
      { id: 'a', label: 'Read our ', limit: 2 },
      { id: 'b', label: 'See B', labelHTML: 'See <a href="https://b.co">B</a>' }
    ])
    // Typing never rewrites the editor, which would move the caret
    expect(editors()[0].innerHTML).toBe('Read our&nbsp;')

    await edit(0, '<br>')
    expect(editors()[0].innerHTML).toBe('')
    expect(choices()[0].label).toBe('')
  })
}

test('a link that is not kept stops looking like one', async () => {
  await mount(FieldKindEnum.MULTIPLE_CHOICE)
  await edit(0, 'Read <a href="javascript:alert(1)">terms</a>')

  expect(editors()[0].innerHTML).toBe('Read terms')
  expect(choices()[0]).toEqual({ id: 'a', label: 'Read terms', limit: 2 })
})

test('Enter adds an option and Backspace removes an empty one', async () => {
  await mount(FieldKindEnum.MULTIPLE_CHOICE)
  const press = (index: number, key: string) =>
    act(async () => {
      editors()[index].dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      )
    })

  await press(0, 'Enter')
  expect(choices().map((c: any) => c.label)).toEqual(['Read the terms', '', 'x <b> & y'])
  await press(0, 'Backspace')
  expect(choices()).toHaveLength(3)
  await press(1, 'Backspace')
  expect(choices().map((c: any) => c.id)).toEqual(['a', 'b'])
})

test('formatting shortcuts do nothing in an option', async () => {
  await mount(FieldKindEnum.MULTIPLE_CHOICE)
  const press = (key: string) => {
    const event = new KeyboardEvent('keydown', {
      key,
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    })
    editors()[0].dispatchEvent(event)
    return event.defaultPrevented
  }

  await act(async () => {
    expect(['b', 'i', 'u', 'c'].map(press)).toEqual([true, true, true, false])
  })
})

test('a linked option is translated with a link editor', () => {
  const [section] = getTranslationSections(
    [
      {
        id: 'q',
        kind: FieldKindEnum.MULTIPLE_CHOICE,
        properties: {
          choices: [
            { id: 'a', label: 'Read the terms', labelHTML: LINKED },
            { id: 'b', label: 'Plain' }
          ]
        }
      }
    ],
    {},
    {}
  )

  expect(section.rows).toMatchObject([
    { itemId: 'a', rich: true, linkOnly: true, source: LINKED },
    { itemId: 'b', rich: false, source: 'Plain' }
  ])
})
