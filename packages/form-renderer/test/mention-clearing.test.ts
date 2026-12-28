import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import { replaceHTML } from '../src/utils/form'

import { type IState, StoreReducer } from '../src/store'

const mention = '<span class="mention" data-mention="kids">_____</span>'

test('a cleared answer shows the placeholder again where a later question repeats it', () => {
  const kids: FormField = { id: 'kids', title: 'Kids', kind: FieldKindEnum.NUMBER }
  const next: FormField = { id: 'next', title: mention, kind: FieldKindEnum.SHORT_TEXT }
  const fields = [kids, next]
  let state = {
    fields,
    allFields: fields,
    thankYouFields: [],
    hiddenFields: [],
    jumpFieldIds: [],
    logics: [],
    values: { kids: 0 },
    scrollIndex: 0,
    query: {},
    passedFieldIds: []
  } as unknown as IState

  state = StoreReducer(state, { type: 'scrollTo', payload: { scrollIndex: 1, scrollTo: 'next' } })
  state = { ...state, values: {} }
  state = StoreReducer(state, { type: 'scrollTo', payload: { scrollIndex: 1, scrollTo: 'next' } })

  // Block renders the title with the current answers
  expect(state.fields[1].title).toBe(mention)
  expect(replaceHTML(state.fields[1].title as string, state.values, state.fields, {}, {})).toBe(
    mention
  )
})
