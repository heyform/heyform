// @vitest-environment jsdom
import {
  ActionEnum,
  ComparisonEnum,
  FieldKindEnum,
  type FormField,
  type Logic
} from '@heyform-inc/shared-types-enums'
import * as Tooltip from '@radix-ui/react-tooltip'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { Country } from '../src/blocks/Country'
import { FileUpload } from '../src/blocks/FileUpload'
import { MultipleChoice } from '../src/blocks/MultipleChoice'
import { PictureChoice } from '../src/blocks/PictureChoice'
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

async function mount(
  fields: FormField[],
  alwaysShowNextButton = false,
  leaving?: FormField,
  extra: Partial<IState> = {}
) {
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
    passedFieldIds: [],
    ...extra
  }

  function Respondent() {
    const [state, dispatch] = useReducer(StoreReducer, initialState)
    const current = state.fields[state.scrollIndex!]

    return (
      <StoreContext.Provider value={{ state, dispatch }}>
        <Tooltip.Provider>
          <output data-question={current.id} data-values={JSON.stringify(state.values)} />
          {current.kind === FieldKindEnum.MULTIPLE_CHOICE && (
            <MultipleChoice key={current.id} field={current} />
          )}
          {current.kind === FieldKindEnum.PICTURE_CHOICE && (
            <PictureChoice key={current.id} field={current} />
          )}
          {current.kind === FieldKindEnum.SHORT_TEXT && (
            <ShortText key={current.id} field={current} />
          )}
          {current.kind === FieldKindEnum.COUNTRY && <Country key={current.id} field={current} />}
          {current.kind === FieldKindEnum.FILE_UPLOAD && (
            <FileUpload key={current.id} field={current} />
          )}
          {leaving && <MultipleChoice field={leaving} transitionState="leaving" />}
        </Tooltip.Provider>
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

for (const kind of [FieldKindEnum.MULTIPLE_CHOICE, FieldKindEnum.PICTURE_CHOICE]) {
  test(`${kind}: an unanswered "Other" can be skipped when optional`, async () => {
    await mount([{ ...choice('fruit', true), kind, validations: { required: false } }, name], true)

    await click('Other')
    await act(async () => nextButton()!.click())
    await wait(0)

    expect(question()).toBe('name')
    expect(values()).toEqual({})
  })

  test(`${kind}: an unanswered required "Other" shows the effective minimum`, async () => {
    await mount([{ ...choice('fruit', true), kind }, name], true)

    await click('Other')
    await act(async () => nextButton()!.click())
    await wait(0)

    expect(question()).toBe('fruit')
    expect(container.querySelector('.heyform-validation-error')?.textContent).toContain(
      'Choose at least 1'
    )
  })
}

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

test('an answer that jumps to an ending waits for Submit', async () => {
  const onSubmit = vi.fn(async () => undefined)
  const end: FormField = { id: 'end', kind: FieldKindEnum.THANK_YOU, title: 'End' }
  const toEnd: Logic = {
    fieldId: 'fruit',
    payloads: [
      {
        id: 'fruit-end',
        condition: { comparison: ComparisonEnum.IS, expected: 'fruit-b' },
        action: { kind: ActionEnum.NAVIGATE, fieldId: 'end' }
      }
    ]
  }

  await mount([choice('fruit'), name], false, undefined, {
    thankYouFields: [end],
    logics: [toEnd],
    jumpFieldIds: ['fruit'],
    onSubmit
  })

  await click('Banana')
  await wait(1200)

  expect(onSubmit).not.toHaveBeenCalled()
  expect(question()).toBe('fruit')

  await act(async () => nextButton()!.click())
  await wait(0)

  expect(onSubmit).toHaveBeenCalledOnce()
})

test('clearing a country waits for a new one', async () => {
  const country: FormField = { id: 'country', kind: FieldKindEnum.COUNTRY, title: 'Country' }

  await mount([country, name], false, undefined, { values: { country: 'FR' } })

  await act(async () =>
    container.querySelector<HTMLButtonElement>('button.heyform-select-clear')!.click()
  )
  await wait(1200)

  expect(question()).toBe('country')
})

test('a file that is turned down waits for another', async () => {
  const upload: FormField = { id: 'upload', kind: FieldKindEnum.FILE_UPLOAD, title: 'Upload' }

  // Coming back to replace a file already chosen
  await mount([upload, name], false, undefined, {
    values: { upload: new File(['x'], 'photo.png', { type: 'image/png' }) }
  })

  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
  const file = new File(['x'], 'setup.exe', { type: 'application/x-msdownload' })

  await act(async () => {
    Object.defineProperty(input, 'files', { value: [file] })
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await wait(1200)

  expect(question()).toBe('upload')
})
