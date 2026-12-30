import { FieldKindEnum, TextValidationTypeEnum } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import {
  MAX_REGEX_ANSWER_LENGTH,
  applyFieldTranslation,
  fieldValuesToAnswers,
  getFieldTranslationSource,
  isValidRegex,
  validateTextRule
} from '../src'

const field = {
  id: 'SHORT_TEXT',
  title: 'short-text.test',
  kind: FieldKindEnum.SHORT_TEXT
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
      SHORT_TEXT: 'hello world'
    }
  )

  expect(answer).toMatchSnapshot()
})

test('empty value should be verified if not required', () => {
  const value = fieldValuesToAnswers(
    [
      {
        ...field,
        validations: { required: false }
      }
    ],
    {
      SHORT_TEXT: ''
    }
  )

  expect(value).toMatchSnapshot()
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

test('should be verified if value length greater then 5', () => {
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
      SHORT_TEXT: 'hello world'
    }
  )

  expect(value).toMatchSnapshot()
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
        SHORT_TEXT: 'hello'
      }
    )
  }).toThrow('The text length must be between 10 to undefined')
})

test('regex validation passes when value matches and fails otherwise', () => {
  const regexField = {
    ...field,
    validations: {
      required: true,
      rule: TextValidationTypeEnum.REGEX,
      pattern: '^[A-Z]{2}-\\d{4}$'
    }
  }

  expect(fieldValuesToAnswers([regexField], { SHORT_TEXT: 'AB-1234' })).toHaveLength(1)
  expect(() => fieldValuesToAnswers([regexField], { SHORT_TEXT: 'ab-1234' })).toThrow(
    'The value does not match the required format'
  )
})

test('regex validation uses custom errorMessage when provided', () => {
  const regexField = {
    ...field,
    validations: {
      rule: TextValidationTypeEnum.REGEX,
      pattern: '^\\d{5}$',
      errorMessage: 'Must be a 5-digit ZIP code'
    }
  }

  expect(fieldValuesToAnswers([regexField], { SHORT_TEXT: '12345' })).toHaveLength(1)
  expect(() => fieldValuesToAnswers([regexField], { SHORT_TEXT: '1234' })).toThrow(
    'Must be a 5-digit ZIP code'
  )
})

test('optional short text with regex or built-in rule allows empty and whitespace-only string', () => {
  const optionalRegexField = {
    ...field,
    validations: {
      required: false,
      rule: TextValidationTypeEnum.IP
    }
  }

  expect(fieldValuesToAnswers([optionalRegexField], { SHORT_TEXT: '' })).toHaveLength(1)
  expect(fieldValuesToAnswers([optionalRegexField], { SHORT_TEXT: '   ' })).toHaveLength(1)
})

test('whitespace-only custom errorMessage falls back to default message', () => {
  const regexField = {
    ...field,
    validations: {
      rule: TextValidationTypeEnum.REGEX,
      pattern: '^\\d+$',
      errorMessage: '   '
    }
  }

  expect(() => fieldValuesToAnswers([regexField], { SHORT_TEXT: 'abc' })).toThrow(
    'The value does not match the required format'
  )
})

test('isValidRegex checks pattern syntax and length safely', () => {
  expect(isValidRegex('^[a-z]+$')).toBe(true)
  expect(isValidRegex('')).toBe(false)
  expect(isValidRegex('[unclosed')).toBe(false)
  expect(isValidRegex('a'.repeat(501))).toBe(false)
})

test('re2js evaluates ReDoS-prone patterns in linear time and caps answer length', () => {
  const evilPattern = '^([a-zA-Z0-9]+)+$'
  const start = Date.now()
  expect(validateTextRule(`${'a'.repeat(40)}!`, TextValidationTypeEnum.REGEX, evilPattern)).toBe(
    false
  )
  expect(Date.now() - start).toBeLessThan(200)

  expect(
    validateTextRule(
      'a'.repeat(MAX_REGEX_ANSWER_LENGTH + 1),
      TextValidationTypeEnum.REGEX,
      '^[a-z]+$'
    )
  ).toBe(false)
})

test('unknown validation rule fails closed', () => {
  expect(validateTextRule('hello', 'unknown_rule' as TextValidationTypeEnum)).toBe(false)
})

test('invalid regex pattern fails safely without throwing SyntaxError', () => {
  const badRegexField = {
    ...field,
    validations: {
      rule: TextValidationTypeEnum.REGEX,
      pattern: '[unclosed'
    }
  }

  expect(() => fieldValuesToAnswers([badRegexField], { SHORT_TEXT: 'abc' })).toThrow(
    'The value does not match the required format'
  )
})

test('errorMessage on short text field is included in form translations', () => {
  const shortTextField = {
    ...field,
    title: ['Code'],
    validations: {
      rule: TextValidationTypeEnum.REGEX,
      pattern: '^\\d{4}$',
      errorMessage: 'Enter 4 digits'
    }
  }

  const source = getFieldTranslationSource(shortTextField)
  expect(source.errorMessage).toBe('Enter 4 digits')

  const translated = applyFieldTranslation(shortTextField, {
    errorMessage: 'Entrez 4 chiffres',
    _source: source
  })
  expect(translated.validations?.errorMessage).toBe('Entrez 4 chiffres')
})

test.each([
  [TextValidationTypeEnum.IP, '192.168.1.1', '999.999.999.999'],
  [TextValidationTypeEnum.IPV4, '10.0.0.1', '2001:db8::1'],
  [TextValidationTypeEnum.IPV6, '2001:db8::1', '192.168.1.1'],
  [TextValidationTypeEnum.FQDN, 'heyform.net', 'not_a_domain'],
  [TextValidationTypeEnum.UUID, '550e8400-e29b-41d4-a716-446655440000', 'not-a-uuid'],
  [TextValidationTypeEnum.ALPHA, 'HeyForm', 'HeyForm123'],
  [TextValidationTypeEnum.ALPHANUMERIC, 'HeyForm123', 'HeyForm-123'],
  [TextValidationTypeEnum.NUMERIC, '12345', '+123.45']
])('built-in validator.js rule %s', (rule, validValue, invalidValue) => {
  const builtInField = {
    ...field,
    validations: { rule }
  }

  expect(fieldValuesToAnswers([builtInField], { SHORT_TEXT: validValue })).toHaveLength(1)
  expect(() => fieldValuesToAnswers([builtInField], { SHORT_TEXT: invalidValue })).toThrow()
})
