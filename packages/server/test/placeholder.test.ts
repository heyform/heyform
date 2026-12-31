import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'
import { describe, test } from 'node:test'

import { sanitizeFormDrafts } from '../src/utils/form-schema'
import { MAX_PLACEHOLDER_LENGTH } from '@heyform-inc/answer-utils'

function sanitize(placeholder: unknown, kind = FieldKindEnum.NUMBER) {
  return sanitizeFormDrafts([{ id: 'q', kind, properties: { score: 1, placeholder } }])[0]
    .properties
}

describe('Question placeholder', () => {
  test('is trimmed, and removed when blank', () => {
    assert.deepStrictEqual(sanitize('  e.g. 160 '), { score: 1, placeholder: 'e.g. 160' })
    assert.deepStrictEqual(sanitize('   '), { score: 1 })
    assert.deepStrictEqual(sanitize(null), { score: 1 })
  })

  test('is removed from questions without a text input', () => {
    assert.deepStrictEqual(sanitize('e.g. 160', FieldKindEnum.RATING), { score: 1 })
  })

  test('is checked inside question groups', () => {
    const [group] = sanitizeFormDrafts([
      {
        id: 'g',
        kind: FieldKindEnum.GROUP,
        properties: {
          fields: [
            { id: 'q', kind: FieldKindEnum.EMAIL, properties: { placeholder: ' you@work.com ' } }
          ]
        }
      }
    ])

    assert.strictEqual(group.properties.fields[0].properties.placeholder, 'you@work.com')
  })

  test('must be text of at most the maximum length', () => {
    const longest = 'a'.repeat(MAX_PLACEHOLDER_LENGTH)

    assert.strictEqual(sanitize(longest).placeholder, longest)
    assert.throws(() => sanitize(`${longest}a`), /at most 200 characters/)
    assert.throws(() => sanitize(160), /must be a string/)
  })
})
