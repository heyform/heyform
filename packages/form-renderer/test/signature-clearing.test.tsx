// @vitest-environment jsdom
import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { Signature } from '../src/blocks/Signature'
import { initI18n } from '../src/i18n'
import { type IState, StoreContext, StoreReducer } from '../src/store'

const pad = vi.hoisted(() =>
  Object.assign(new EventTarget(), {
    clear: vi.fn(),
    fromDataURL: vi.fn(),
    toDataURL: vi.fn(),
    off: vi.fn()
  })
)

vi.mock('signature_pad', () => ({
  default: vi.fn(function () {
    return pad
  })
}))

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  initI18n()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

async function mount(required: boolean) {
  const field: FormField = {
    id: 'signature',
    title: 'Signature',
    kind: FieldKindEnum.SIGNATURE,
    validations: { required }
  }
  const signature = 'data:image/png;base64,AAAA'
  const onSubmit = vi.fn(async () => undefined)
  const initialState: IState = {
    instanceId: 'test',
    formId: 'signature-test',
    allFields: [field],
    thankYouFields: [],
    fields: [field],
    hiddenFields: [],
    jumpFieldIds: [],
    logics: [],
    values: { signature },
    scrollIndex: 0,
    isScrollNextDisabled: false,
    query: {},
    locale: 'en',
    theme: {},
    questionCount: 1,
    percentage: 0,
    passedFieldIds: [],
    onSubmit
  }

  function Respondent() {
    const [state, dispatch] = useReducer(StoreReducer, initialState)
    return (
      <StoreContext.Provider value={{ state, dispatch }}>
        <Signature field={field} />
      </StoreContext.Provider>
    )
  }

  await act(async () => root.render(<Respondent />))
  expect(pad.fromDataURL).toHaveBeenCalledWith(signature)
  return onSubmit
}

async function clear() {
  pad.clear.mockClear()
  const button = container.querySelector<HTMLButtonElement>('.heyform-signature-pad button')!
  await act(async () => button.click())
  expect(pad.clear).toHaveBeenCalledOnce()
}

async function submit() {
  const button = container.querySelector<HTMLButtonElement>('button[type="submit"]')!
  await act(async () => button.click())
}

test('clearing a required signature prevents submission and shows the validation error', async () => {
  const onSubmit = await mount(true)
  await clear()
  await submit()
  expect(onSubmit).not.toHaveBeenCalled()
  expect(container.querySelector('.heyform-validation-error')?.textContent).toBe(
    'This field is required'
  )
})

test('clearing an optional signature submits an unanswered value', async () => {
  const onSubmit = await mount(false)
  await clear()
  await submit()
  expect(onSubmit).toHaveBeenCalledWith({ signature: undefined }, false, undefined)
})

test('drawing after clearing submits only the new signature', async () => {
  const onSubmit = await mount(true)
  await clear()
  const signature = 'data:image/png;base64,BBBB'
  pad.toDataURL.mockReturnValueOnce(signature)
  await act(async () => {
    pad.dispatchEvent(new Event('endStroke'))
  })
  await submit()
  expect(onSubmit).toHaveBeenCalledWith({ signature }, false, undefined)
})
