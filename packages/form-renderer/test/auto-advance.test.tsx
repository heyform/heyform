// @vitest-environment jsdom
import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { MultipleChoice } from '../src/blocks/MultipleChoice'
import { ShortText } from '../src/blocks/ShortText'
import { initI18n } from '../src/i18n'
import { type IState, StoreContext, StoreReducer } from '../src/store'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  ;(window as any).heyform = { device: { mobile: false } }
  initI18n()
  vi.useFakeTimers()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.useRealTimers()
})

function choice(id: string, allowOther = false): FormField {
  return {
    id,
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title: id,
    properties: {
      allowOther,
      choices: [
        { id: `${id}-a`, label: 'Apple' },
        { id: `${id}-b`, label: 'Banana' }
      ]
    },
    validations: { required: true }
  }
}

const name: FormField = { id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: 'Name' }

async function mount(fields: FormField[], alwaysShowNextButton = false, leaving?: FormField) {
  const initialState: IState = {
    instanceId: 'test',
    formId: 'auto-advance-test',
    allFields: fields,
    fields,
    thankYouFields: [],
    hiddenFields: [],
    jumpFieldIds: [],
    logics: [],
    values: {},
    scrollIndex: leaving ? fields.indexOf(leaving) + 1 : 0,
    isScrollNextDisabled: false,
    alwaysShowNextButton,
    query: {},
    locale: 'en',
    theme: {},
    questionCount: 0,
    percentage: 0,
    passedFieldIds: []
  }

  function Respondent() {
    const [state, dispatch] = useReducer(StoreReducer, initialState)
    const current = state.fields[state.scrollIndex!]

    return (
      <StoreContext.Provider value={{ state, dispatch }}>
        <output data-question={current.id} data-values={JSON.stringify(state.values)} />
        {current.kind === FieldKindEnum.MULTIPLE_CHOICE && (
          <MultipleChoice key={current.id} field={current} />
        )}
        {current.kind === FieldKindEnum.SHORT_TEXT && (
          <ShortText key={current.id} field={current} />
        )}
        {leaving && <MultipleChoice field={leaving} transitionState="leaving" />}
      </StoreContext.Provider>
    )
  }

  await act(async () => root.render(<Respondent />))
}

function question() {
  return container.querySelector('output')!.dataset.question
}

function values() {
  return JSON.parse(container.querySelector('output')!.dataset.values!)
}

function nextButton() {
  return container.querySelector<HTMLButtonElement>('button[type="submit"]')
}

async function click(label: string) {
  const option = Array.from(container.querySelectorAll<HTMLElement>('.heyform-radio')).find(radio =>
    radio.textContent?.includes(label)
  )!

  await act(async () => option.click())
}

async function wait(ms: number) {
  await act(async () => vi.advanceTimersByTimeAsync(ms))
}

async function typeOther(text: string) {
  const input = container.querySelector<HTMLInputElement>('.heyform-radio-other input')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!

  await act(async () => {
    setValue.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

test('choosing an answer moves to the next question without a Next button', async () => {
  await mount([choice('fruit'), name])

  expect(nextButton()).toBeNull()

  await click('Banana')
  await wait(600)

  expect(question()).toBe('name')
  expect(values()).toEqual({ fruit: { value: ['fruit-b'] } })
})

test('changing the answer quickly moves on by one question only', async () => {
  await mount([choice('fruit'), choice('veg'), name])

  await click('Apple')
  await wait(200)
  await click('Banana')
  await wait(1200)

  expect(question()).toBe('veg')
  expect(values()).toEqual({ fruit: { value: ['fruit-b'] } })
})

test('typing an "Other" answer waits for Next', async () => {
  await mount([choice('fruit', true), name])

  await click('Other')
  await wait(600)
  await typeOther('Ki')
  await wait(600)
  await typeOther('Kiwi')
  await wait(600)

  expect(question()).toBe('fruit')

  await act(async () => nextButton()!.click())
  await wait(0)

  expect(question()).toBe('name')
  expect(values()).toEqual({ fruit: { value: [], other: 'Kiwi' } })
})

test('with the Next button always shown, choosing an answer stays put', async () => {
  await mount([choice('fruit'), name], true)

  await click('Banana')
  await wait(600)

  expect(question()).toBe('fruit')

  await act(async () => nextButton()!.click())
  await wait(0)

  expect(question()).toBe('name')
})

test('a shortcut key moves on from the question on screen, not the one sliding out', async () => {
  const fruit = choice('fruit')

  await mount([fruit, choice('veg'), name], false, fruit)
  expect(question()).toBe('veg')

  await act(async () => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }))
  })
  await wait(1200)

  expect(question()).toBe('name')
  expect(values()).toEqual({ veg: { value: ['veg-b'] } })
})
