// @vitest-environment jsdom
import {
  FieldKindEnum,
  type FormField,
  TextValidationTypeEnum
} from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { ShortText } from '../src/blocks/ShortText'
import { initI18n } from '../src/i18n'
import { type IState, StoreContext, StoreReducer } from '../src/store'

let container: HTMLDivElement
let root: Root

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

function Harness({ field, onSubmit }: { field: FormField; onSubmit: () => void }) {
  const initial: IState = {
    fields: [field],
    allFields: [field],
    thankYouFields: [],
    jumpFieldIds: [],
    values: {},
    scrollIndex: 0,
    onSubmit
  }
  const [state, dispatch] = useReducer(StoreReducer, initial)

  return (
    <StoreContext.Provider value={{ state, dispatch }}>
      <ShortText field={field} />
    </StoreContext.Provider>
  )
}

async function setInputValue(value: string) {
  const input = container.querySelector('input') as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function submitForm() {
  const form = container.querySelector('form')!
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}

test('ShortText shows custom error message when regex validation fails', async () => {
  let submitted = 0
  const field: FormField = {
    id: 'code',
    kind: FieldKindEnum.SHORT_TEXT,
    title: 'Code',
    validations: {
      required: true,
      rule: TextValidationTypeEnum.REGEX,
      pattern: '^[A-Z]{2}-\\d{4}$',
      errorMessage: 'Use format AB-1234'
    }
  }

  await act(async () => {
    root.render(<Harness field={field} onSubmit={() => submitted++} />)
  })

  await setInputValue('bad')
  await submitForm()

  expect(submitted).toBe(0)
  expect(container.textContent).toContain('Use format AB-1234')

  await setInputValue('AB-1234')
  await submitForm()

  expect(submitted).toBe(1)
})

test('ShortText validates built-in validator.js IP rule', async () => {
  let submitted = 0
  const field: FormField = {
    id: 'ip',
    kind: FieldKindEnum.SHORT_TEXT,
    title: 'IP Address',
    validations: {
      rule: TextValidationTypeEnum.IP
    }
  }

  await act(async () => {
    root.render(<Harness field={field} onSubmit={() => submitted++} />)
  })

  await setInputValue('999.999.1.1')
  await submitForm()

  expect(submitted).toBe(0)
  expect(container.textContent).toContain('Please enter a valid IP address')

  await setInputValue('192.168.1.1')
  await submitForm()

  expect(submitted).toBe(1)
})
