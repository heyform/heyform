import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import { answersToJson, answersToPlain, fieldValuesToAnswers } from '../src'

test.each([
  ['full name', FieldKindEnum.FULL_NAME],
  ['address', FieldKindEnum.ADDRESS],
  ['date range', FieldKindEnum.DATE_RANGE],
  ['legal terms', FieldKindEnum.LEGAL_TERMS],
  ['file upload', FieldKindEnum.FILE_UPLOAD],
  ['payment', FieldKindEnum.PAYMENT]
])('blank optional %s exports as empty text', (_, kind) => {
  const answers = fieldValuesToAnswers(
    [
      {
        id: 'f',
        title: 'Q',
        kind,
        validations: { required: false },
        properties: {}
      } as any
    ],
    {}
  )

  expect(answersToPlain(answers)).toBe('Q\n')
  expect(answersToJson(answers, { plain: true })).toEqual({ f: '' })
})

const blankAddressAnswer = {
  id: 'f',
  title: 'Q',
  kind: FieldKindEnum.ADDRESS,
  properties: {},
  value: {
    address1: '',
    address2: '',
    city: '',
    state: '',
    zip: '',
    country: ''
  }
} as any

test('blank address object exports as empty text in plain text', () => {
  expect(answersToPlain([blankAddressAnswer])).toBe('Q\n')
})

test('blank address object exports as empty text in plain json', () => {
  expect(answersToJson([blankAddressAnswer], { plain: true })).toEqual({ f: '' })
})

test('full address object keeps its plain text format', () => {
  const answer = {
    ...blankAddressAnswer,
    value: {
      address1: 'address1',
      address2: 'address2',
      city: 'city',
      state: 'state',
      zip: 'zip',
      country: 'country'
    }
  }

  expect(answersToPlain([answer])).toBe('Q\naddress1 , address2 city , state , country zip')
  expect(answersToJson([answer], { plain: true })).toEqual({
    f: 'address1 , address2 city , state , country zip'
  })
})
