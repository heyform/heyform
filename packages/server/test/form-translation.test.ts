import { FieldKindEnum, FormField } from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import { getFormTranslationSource, normalizeTranslationLanguages } from '../src/utils/translation'

function testSourceIncludesQuestionsInsideGroups() {
  const fields: FormField[] = [
    { id: 'top', kind: FieldKindEnum.SHORT_TEXT, title: ['Top'] },
    {
      id: 'group',
      kind: FieldKindEnum.GROUP,
      title: ['Group'],
      properties: {
        fields: [
          { id: 'nested', kind: FieldKindEnum.LONG_TEXT, title: ['Nested'], description: ['Help'] }
        ]
      }
    }
  ]

  assert.deepStrictEqual(getFormTranslationSource(fields), {
    top: { title: 'Top' },
    group: { title: 'Group' },
    nested: { title: 'Nested', description: 'Help' }
  })
}

// A choice question without a title or description used to crash the job
function testChoicesAreSentWithoutATitle() {
  const fields: FormField[] = [
    {
      id: 'choice',
      kind: FieldKindEnum.MULTIPLE_CHOICE,
      properties: {
        choices: [
          { id: 'a', label: 'Apple' },
          { id: 'b', label: 'Banana' }
        ]
      }
    },
    { id: 'blank', kind: FieldKindEnum.SHORT_TEXT }
  ]

  assert.deepStrictEqual(getFormTranslationSource(fields), {
    choice: { choices: { a: 'Apple', b: 'Banana' } }
  })
  assert.deepStrictEqual(getFormTranslationSource(undefined), {})
}

// The settings page offers Spanish, so the server must keep it
function testSpanishIsATranslationLanguage() {
  assert.deepStrictEqual(normalizeTranslationLanguages(['es', 'ES']), ['es'])
}

async function run() {
  testSourceIncludesQuestionsInsideGroups()
  testChoicesAreSentWithoutATitle()
  testSpanishIsATranslationLanguage()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
