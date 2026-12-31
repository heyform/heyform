import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import { fieldValuesToAnswers } from '../src'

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

test('negative value should be verified if there is no min', () => {
  const answers = fieldValuesToAnswers([field], {
    NUMBER: -5
  })

  expect(answers[0].value).toBe(-5)
})
