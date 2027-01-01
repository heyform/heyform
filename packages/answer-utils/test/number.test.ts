import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import { fieldValuesToAnswers, fieldsToValidateRules } from '../src'

const field = {
  id: 'NUMBER',
  title: 'number.test',
  kind: FieldKindEnum.NUMBER
}

test('correct value should be verified', () => {
  const answer = fieldValuesToAnswers(
    [
      {
        ...field,
        validations: { required: true }
      }
    ],
    {
      NUMBER: 5
    }
  )

  expect(answer).toMatchSnapshot()
})

test('undefined value should be verified if not required', () => {
  const value = fieldValuesToAnswers(
    [
      {
        ...field,
        validations: { required: false }
      }
    ],
    {}
  )

  expect(value).toMatchSnapshot()
})

test('should be verified if value greater then 5', () => {
  const value = fieldValuesToAnswers(
    [
      {
        ...field,
        validations: {
          min: 5
        }
      }
    ],
    {
      NUMBER: 7
    }
  )

  expect(value).toMatchSnapshot()
})

test('empty value should throw error', () => {
  expect(() => {
    fieldValuesToAnswers([field], {
      NUMBER: ''
    })
  }).toThrow('This field should be a number')
})

test('invalid number value should throw error', () => {
  expect(() => {
    fieldValuesToAnswers([field], {
      NUMBER: 'N5'
    })
  }).toThrow('This field should be a number')
})

test('should throw error if value length less then 10', () => {
  expect(() => {
    fieldValuesToAnswers(
      [
        {
          ...field,
          validations: {
            min: 10
          }
        }
      ],
      {
        NUMBER: 5
      }
    )
  }).toThrow('The number must be between 10 to undefined')
})

test('number bounds include zero and compare the full decimal value', () => {
  const withMax = (max: number, value: number | string) =>
    fieldValuesToAnswers([{ ...field, validations: { max } }], { NUMBER: value })

  expect(() => withMax(10, '10.9')).toThrow('The number must be between')
  expect(() => withMax(10, 10)).not.toThrow()
  expect(() => withMax(0, 1)).toThrow('The number must be between')
  expect(() => withMax(0, 0)).not.toThrow()
  expect(() => fieldValuesToAnswers([field], { NUMBER: NaN })).toThrow()
})

test('decimal number bounds are enforced', () => {
  const bounds = { min: 0.5, max: 1.5 }
  const withBounds = (value: number) =>
    fieldValuesToAnswers([{ ...field, validations: bounds }], { NUMBER: value })

  expect(() => withBounds(0.4)).toThrow('The number must be between 0.5 to 1.5')
  expect(() => withBounds(1.6)).toThrow('The number must be between 0.5 to 1.5')
  expect(() => withBounds(1.25)).not.toThrow()
})

test('negative number bounds are enforced', () => {
  const bounds = { min: -5, max: -1 }
  const withBounds = (value: number) =>
    fieldValuesToAnswers([{ ...field, validations: bounds }], { NUMBER: value })

  expect(() => withBounds(-6)).toThrow('The number must be between -5 to -1')
  expect(() => withBounds(0)).toThrow('The number must be between -5 to -1')
  expect(() => withBounds(-3)).not.toThrow()
})

test('permissive number bounds apply only to number fields', () => {
  const bounds = { min: -5.5, max: 1.5 }
  const [numberRule] = fieldsToValidateRules([{ ...field, validations: bounds }])

  expect(numberRule.min).toBe(-5.5)
  expect(numberRule.max).toBe(1.5)

  const nonNumberFields = [
    {
      id: 'SHORT_TEXT',
      title: 'short-text.test',
      kind: FieldKindEnum.SHORT_TEXT,
      validations: bounds
    },
    {
      id: 'MULTIPLE_CHOICE',
      title: 'multiple-choice.test',
      kind: FieldKindEnum.MULTIPLE_CHOICE,
      validations: bounds
    }
  ]

  for (const field of nonNumberFields) {
    const [rule] = fieldsToValidateRules([field])

    expect(rule.min).toBeUndefined()
    expect(rule.max).toBeUndefined()
  }

  expect(() =>
    fieldValuesToAnswers([nonNumberFields[0]], { SHORT_TEXT: 'hello world' })
  ).not.toThrow()
})

test('negative value should be verified if there is no min', () => {
  const answers = fieldValuesToAnswers([field], {
    NUMBER: -5
  })

  expect(answers[0].value).toBe(-5)
})
