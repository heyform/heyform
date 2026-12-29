import { FieldKindEnum, TextValidationTypeEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'
import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'
import { describe, test } from 'node:test'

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
