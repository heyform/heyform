import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import {
  answersToApiObject,
  answersToHtml,
  answersToJson,
  answersToPlain,
  fieldValuesToAnswers
} from '../src'
import fields from './fixtures/fields.json'
import values from './fixtures/values.json'

const answers = fieldValuesToAnswers(fields as any, values)

test('should convert value to text', () => {
  expect(answersToPlain(answers)).toMatchSnapshot()
})

test('should convert value to html', () => {
  expect(answersToHtml(answers)).toMatchSnapshot()
})

test('should convert value to api object', () => {
  expect(answersToApiObject(answers)).toMatchSnapshot()
})

test('should convert value to json', () => {
  expect(answersToJson(answers)).toMatchSnapshot()
})

test('should convert value to flat json', () => {
  expect(answersToJson(answers, { plain: true })).toMatchSnapshot()
})

test.each([
  ['usd', '$12.34'],
  ['EUR', '€12.34'],
  ['sgd', 'SGD 12.34']
])('formats %s payments in plain exports', (currency, price) => {
  const payment = fieldValuesToAnswers([{ id: 'pay', title: 'Pay', kind: FieldKindEnum.PAYMENT }], {
    pay: { amount: 1234, currency, paymentIntentId: 'pi_1' }
  })

  expect(answersToJson(payment, { plain: true }).pay).toBe(`Succeeded ${price}`)
})
