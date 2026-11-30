import { FieldKindEnum, FormField } from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import {
  getFormTranslationSource,
  getOutdatedTranslationUpdates,
  normalizeTranslationLanguages
} from '../src/utils/translation'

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

function testOnlyTranslationsOfChangedTextAreCleared() {
  const choice = (label: string): FormField => ({
    id: 'choice',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title: ['Fruit'],
    properties: { choices: [{ id: 'a', label }] }
  })
  const nested = (title: string): FormField => ({
    id: 'group',
    kind: FieldKindEnum.GROUP,
    title: ['Group'],
    properties: { fields: [{ id: 'nested', kind: FieldKindEnum.SHORT_TEXT, title: [title] }] }
  })
  const kept: FormField = { id: 'kept', kind: FieldKindEnum.SHORT_TEXT, title: ['Same'] }
  const translations = {
    fr: { choice: { title: 'Fruit' }, nested: { title: 'Avant' }, kept: { title: 'Pareil' } },
    de: { kept: { title: 'Gleich' } }
  }

  assert.deepStrictEqual(
    getOutdatedTranslationUpdates(
      [choice('Apple'), nested('Before'), kept],
      [choice('Pear'), nested('After'), kept, { id: 'new', kind: FieldKindEnum.SHORT_TEXT }],
      translations
    ),
    { 'translations.fr.choice': null, 'translations.fr.nested': null }
  )
  // A question whose text was all removed loses its translation too
  assert.deepStrictEqual(
    getOutdatedTranslationUpdates(
      [kept],
      [{ id: 'kept', kind: FieldKindEnum.SHORT_TEXT }],
      translations
    ),
    { 'translations.fr.kept': null, 'translations.de.kept': null }
  )
  assert.deepStrictEqual(getOutdatedTranslationUpdates([kept], [kept], translations), {})
  assert.deepStrictEqual(getOutdatedTranslationUpdates([kept], [], undefined), {})
}

async function run() {
  testSourceIncludesQuestionsInsideGroups()
  testChoicesAreSentWithoutATitle()
  testSpanishIsATranslationLanguage()
  testOnlyTranslationsOfChangedTextAreCleared()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
