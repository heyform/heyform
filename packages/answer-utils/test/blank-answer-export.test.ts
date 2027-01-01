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
