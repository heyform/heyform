import { FieldKindEnum, type FormField, INPUT_FIELD_KINDS } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import { applyFieldTranslation, getFieldPlaceholder, getFieldTranslationSource } from '../src'

const field: FormField = {
  id: 'width',
  kind: FieldKindEnum.NUMBER,
  title: ['Width in cm'],
  properties: { placeholder: ' e.g. 160 ' }
}

test.each(INPUT_FIELD_KINDS)('%s uses its own placeholder', kind => {
  expect(getFieldPlaceholder({ ...field, kind })).toBe('e.g. 160')
})

test.each([undefined, '', '   '])('a placeholder of %j falls back to the default', placeholder => {
  const blank = { ...field, properties: { placeholder } }

  expect(getFieldPlaceholder(blank)).toBeUndefined()
  expect(getFieldTranslationSource(blank)).not.toHaveProperty('placeholder')
})

test('a question that has since become another type has no placeholder', () => {
  const rating = { ...field, kind: FieldKindEnum.RATING }

  expect(getFieldPlaceholder(rating)).toBeUndefined()
  expect(getFieldTranslationSource(rating)).not.toHaveProperty('placeholder')
})

test('the placeholder is translated until its text changes', () => {
  const source = getFieldTranslationSource(field)
  const entry = { placeholder: 'p. ex. 160', _source: source }

  expect(source.placeholder).toBe('e.g. 160')
  expect(getFieldPlaceholder(applyFieldTranslation(field, entry))).toBe('p. ex. 160')

  const changed = { ...field, properties: { placeholder: 'e.g. 200' } }
  expect(getFieldPlaceholder(applyFieldTranslation(changed, entry))).toBe('e.g. 200')
})
