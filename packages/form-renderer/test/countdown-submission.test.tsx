// @vitest-environment jsdom
import {
  ActionEnum,
  ComparisonEnum,
  FieldKindEnum,
  type FormField,
  type Logic
} from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { applyLogicToFields } from '@heyform-inc/answer-utils'

import { FormRenderer } from '../src/Renderer'
import { initI18n } from '../src/i18n'
import { type IState, type ISubmitResult, StoreContext, StoreReducer } from '../src/store'
import { Header } from '../src/views/Header'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, { heyform: { device: { mobile: false } } })
  vi.useFakeTimers()
  initI18n()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  container.remove()
})

const question: FormField = {
  id: 'q1',
  kind: FieldKindEnum.SHORT_TEXT,
  title: 'q1',
  validations: {}
}

function ending(id: string, discardSubmission?: boolean): FormField {
  return { id, kind: FieldKindEnum.THANK_YOU, title: id, properties: { discardSubmission } }
}

const logics: Logic[] = [
  {
    fieldId: 'q1',
    payloads: [
      {
        id: 'p1',
        condition: { comparison: ComparisonEnum.IS, expected: 'yes' },
        action: { kind: ActionEnum.NAVIGATE, fieldId: 'saved' }
      }
    ]
  }
]

async function expire(
  fields: FormField[],
  query: Record<string, any> = {},
  submitResult?: ISubmitResult
) {
  const onSubmit = vi.fn(async () => submitResult)
  const thankYouFields = fields.filter(field => field.kind === FieldKindEnum.THANK_YOU)
  const initialState: IState = {
    instanceId: 'test',
    formId: 'countdown-test',
    allFields: fields.filter(field => field.kind !== FieldKindEnum.THANK_YOU),
    thankYouFields,
    hiddenFields: [],
    jumpFieldIds: ['q1'],
    logics,
    values: {},
    ...applyLogicToFields(fields, logics, [], {}),
    scrollIndex: 0,
    query,
    locale: 'en',
    theme: {},
    questionCount: 0,
    percentage: 0,
    settings: { enableTimeLimit: true, timeLimit: 60 },
    onSubmit
  }

  function Respondent() {
    const [state, dispatch] = useReducer(StoreReducer, initialState)

    return (
      <StoreContext.Provider value={{ state, dispatch }}>
        {state.isSubmitted ? (
          <output
            data-ending={state.thankYouFieldId ?? 'none'}
            data-pseudonym-id={state.pseudonymId}
          />
        ) : (
          <Header />
        )}
      </StoreContext.Provider>
    )
  }

  await act(async () => root.render(<Respondent />))
  await runOutOfTime()

  return onSubmit
}

async function runOutOfTime() {
  await act(async () => {
    vi.advanceTimersByTime(60000)
  })
}

async function mountTimedForm(fields: FormField[], openedAt = Date.now(), rules?: Logic[]) {
  const onSubmit = vi.fn<NonNullable<IState['onSubmit']>>(async () => {})
  const form = {
    id: 'timed',
    fields,
    logics: rules,
    settings: { enableTimeLimit: true, timeLimit: 60 }
  }
  await act(async () =>
    root.render(<FormRenderer locale="en" form={form} openedAt={openedAt} onSubmit={onSubmit} />)
  )
  return onSubmit
}

async function answer(value: string) {
  const input = container.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function submit() {
  await act(async () =>
    container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
  )
}

test('an already expired countdown submits once on mount', async () => {
  const onSubmit = await mountTimedForm([question], Date.now() - 61000)
  expect(onSubmit).toHaveBeenCalledOnce()
  await runOutOfTime()
  expect(onSubmit).toHaveBeenCalledOnce()
})

test('timeout includes the active input and keeps earlier answers during a transition', async () => {
  const onSubmit = await mountTimedForm([question, { ...question, id: 'q2' }], Date.now() - 59500)
  await answer('first')
  await submit()
  await answer('still typing')
  await act(async () => {
    vi.advanceTimersByTime(500)
  })

  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ q1: 'first', q2: 'still typing' }, true)
})

test('the live answer also determines which ending handles the timeout', async () => {
  const onSubmit = await mountTimedForm(
    [question, ending('later', true), ending('saved')],
    Date.now(),
    logics
  )
  await answer('yes')
  await runOutOfTime()

  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ q1: 'yes' }, true)
  expect(container.querySelector('.heyform-thank-you')?.textContent).toContain('saved')
})

test('a failed manual attempt releases the lock for the timeout submission', async () => {
  const onSubmit = await mountTimedForm([question])
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    onSubmit.mockRejectedValueOnce(new Error('Request failed'))
    await answer('retry')
    await submit()
    await runOutOfTime()

    expect(onSubmit).toHaveBeenCalledTimes(2)
    expect(onSubmit).toHaveBeenLastCalledWith({ q1: 'retry' }, true)
  } finally {
    error.mockRestore()
  }
})

test.each(['manual', 'timeout'])(
  'only the first submission runs when %s starts first',
  async first => {
    const onSubmit = await mountTimedForm([question])
    const pending = Promise.withResolvers<void>()
    onSubmit.mockReturnValue(pending.promise)
    await answer('answer')

    if (first === 'manual') {
      await submit()
      await runOutOfTime()
    } else {
      await runOutOfTime()
      await submit()
    }

    expect(onSubmit).toHaveBeenCalledOnce()
    expect(!!onSubmit.mock.calls[0][1]).toBe(first === 'timeout')
    await act(async () => pending.resolve())
    expect(container.querySelector('.heyform-thank-you')).not.toBeNull()
  }
)

test('running out of time on a discarding route shows the ending without submitting', async () => {
  const onSubmit = await expire([question, ending('later', true), ending('saved')])

  expect(onSubmit).not.toHaveBeenCalled()
  expect(container.querySelector('output')?.getAttribute('data-ending')).toBe('later')
})

test('running out of time on any other route sends what was answered and shows its ending', async () => {
  const onSubmit = await expire([question, ending('saved'), ending('later', true)])

  expect(onSubmit).toHaveBeenCalledWith({}, true)
  expect(container.querySelector('output')?.getAttribute('data-ending')).toBe('saved')
})

test('running out of time on a discarding route keeps the embed open', async () => {
  const postMessage = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {})

  await expire([question, ending('later', true), ending('saved')], { hideAfterSubmit: true })

  expect(postMessage).not.toHaveBeenCalled()
  postMessage.mockRestore()
})

test('running out of time with a response ID keeps the embed open to show it', async () => {
  const postMessage = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {})

  await expire(
    [question, ending('saved'), ending('later', true)],
    { hideAfterSubmit: true },
    { pseudonymId: '7KQ2-9MX4' }
  )

  expect(container.querySelector('output')?.getAttribute('data-pseudonym-id')).toBe('7KQ2-9MX4')
  expect(postMessage).not.toHaveBeenCalled()
  postMessage.mockRestore()
})
