import { FieldKindEnum, TextValidationTypeEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'
import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'
import { describe, test } from 'node:test'

import { assertValidShortTextValidations, sanitizeFormDrafts } from '../src/utils/form-schema'
import { fieldValuesToAnswers } from '@heyform-inc/answer-utils'

const { ValidationInput } = require('@graphql')

describe('ShortText validation', () => {
  test('ValidationInput accepts valid built-in rule, regex pattern, and custom errorMessage', () => {
    const input = plainToInstance(ValidationInput, {
      required: true,
      rule: TextValidationTypeEnum.REGEX,
      pattern: '^[A-Z]{2}-\\d{4}$',
      errorMessage: 'Must match AB-1234'
    })

    assert.deepStrictEqual(validateSync(input as object), [])
  })

  test('ValidationInput rejects invalid validation rule enum value', () => {
    const input = plainToInstance(ValidationInput, {
      rule: 'not_a_real_rule'
    })

    assert.ok(validateSync(input as object).length > 0)
  })

  test('sanitizeFormDrafts validates short text rules and strips them from other fields', () => {
    const [shortText, longText] = sanitizeFormDrafts([
      {
        id: 'f1',
        kind: FieldKindEnum.SHORT_TEXT,
        validations: {
          rule: TextValidationTypeEnum.REGEX,
          pattern: '^\\d+$',
          errorMessage: '  Digits only  '
        }
      },
      {
        id: 'f2',
        kind: FieldKindEnum.LONG_TEXT,
        validations: {
          required: true,
          rule: TextValidationTypeEnum.NUMERIC,
          pattern: 'abc',
          errorMessage: 'bad'
        }
      }
    ])

    assert.strictEqual(shortText.validations.errorMessage, 'Digits only')
    assert.strictEqual(longText.validations.rule, undefined)
    assert.strictEqual(longText.validations.pattern, undefined)
    assert.strictEqual(longText.validations.errorMessage, undefined)

    assert.throws(() =>
      sanitizeFormDrafts([
        {
          id: 'f3',
          kind: FieldKindEnum.SHORT_TEXT,
          validations: { rule: 'unknown_rule' }
        }
      ])
    )
  })

  test('assertValidShortTextValidations blocks publishing empty or invalid regex', () => {
    assert.throws(() =>
      assertValidShortTextValidations([
        {
          id: 'f1',
          kind: FieldKindEnum.SHORT_TEXT,
          validations: { rule: TextValidationTypeEnum.REGEX, pattern: '' }
        }
      ])
    )

    assert.throws(() =>
      assertValidShortTextValidations([
        {
          id: 'f1',
          kind: FieldKindEnum.SHORT_TEXT,
          validations: { rule: TextValidationTypeEnum.REGEX, pattern: '[unclosed' }
        }
      ])
    )

    assert.doesNotThrow(() =>
      assertValidShortTextValidations([
        {
          id: 'f1',
          kind: FieldKindEnum.SHORT_TEXT,
          validations: { rule: TextValidationTypeEnum.REGEX, pattern: '^\\d+$' }
        }
      ])
    )
  })

  test('server submission validation enforces short text regex and built-in rules', () => {
    const fields = [
      {
        id: 'ip',
        title: 'IP Address',
        kind: FieldKindEnum.SHORT_TEXT,
        validations: {
          required: true,
          rule: TextValidationTypeEnum.IP
        }
      }
    ]

    assert.strictEqual(fieldValuesToAnswers(fields, { ip: '192.168.1.1' }).length, 1)
    assert.throws(() => fieldValuesToAnswers(fields, { ip: 'invalid-ip' }))
  })
})
