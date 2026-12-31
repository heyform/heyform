// @vitest-environment jsdom
import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { Email } from '../src/blocks/Email'
import { LongText } from '../src/blocks/LongText'
import { Number } from '../src/blocks/Number'
import { ShortText } from '../src/blocks/ShortText'
import { Website } from '../src/blocks/Website'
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

function Harness({ Block, field }: { Block: typeof ShortText; field: FormField }) {
  const initial: IState = {
    fields: [field],
    allFields: [field],
    thankYouFields: [],
    jumpFieldIds: [],
    values: {},
    scrollIndex: 0
  }
  const [state, dispatch] = useReducer(StoreReducer, initial)

  return (
    <StoreContext.Provider value={{ state, dispatch }}>
      <Block field={field} />
    </StoreContext.Provider>
  )
}

// Long text is an editable div, whose placeholder is drawn from a data attribute
function shownPlaceholder() {
  return (
    container.querySelector('input')?.placeholder ??
    container.querySelector('.heyform-textarea')?.getAttribute('data-placeholder')
  )
}

test.each([
  [FieldKindEnum.SHORT_TEXT, ShortText, 'Your answer goes here'],
  [FieldKindEnum.LONG_TEXT, LongText, 'Your answer goes here'],
  [FieldKindEnum.NUMBER, Number, 'Your answer goes here'],
  [FieldKindEnum.EMAIL, Email, 'email@example.com'],
  [FieldKindEnum.URL, Website, 'https://example.com']
])('%s shows its own placeholder, or the default without one', async (kind, Block, fallback) => {
  const field: FormField = { id: 'q', kind, title: 'Question' }

  await act(async () => root.render(<Harness Block={Block} field={field} />))
  expect(shownPlaceholder()).toBe(fallback)

  const custom = { ...field, properties: { placeholder: 'e.g. 160' } }
  await act(async () => root.render(<Harness Block={Block} field={custom} />))
  expect(shownPlaceholder()).toBe('e.g. 160')
})
