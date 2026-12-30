import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import {
  countUntranslated,
  getTranslationSections,
  setTranslationValue
} from '../src/pages/form/Builder/Translations/utils'
import {
  FORM_TRANSLATION_KEYS,
  LIST_TRANSLATION_KEYS,
  RICH_TRANSLATION_KEYS,
  TEXT_TRANSLATION_KEYS,
  VALIDATION_TRANSLATION_KEYS
} from '@heyform-inc/answer-utils'

import en from '../src/locales/en.json'

const fields: FormField[] = [
  {
    id: 'group',
    kind: FieldKindEnum.GROUP,
    title: ['Your details'],
    properties: {
      fields: [
        {
          id: 'fruit',
          kind: FieldKindEnum.MULTIPLE_CHOICE,
          title: [['b', ['Favourite']], ' fruit'],
          properties: {
            buttonText: 'Continue',
            choices: [
              { id: 'a', label: 'Apple' },
              { id: 'b', label: 'Banana' }
            ]
          }
        }
      ]
    }
  },
  { id: 'blank', kind: FieldKindEnum.SHORT_TEXT }
]

test('rows list every text with its translation and status, in the builder order', () => {
  const sections = getTranslationSections(
    fields,
    {
      closedFormTitle: 'Closed',
      closedFormDescription: '',
      enableSubmitButtonText: true,
      submitButtonText: 'Get my estimate'
    },
    {
      fruit: {
        title: [['b', ['Préféré']], ' fruit'],
        buttonText: 'Continuer',
        choices: { a: 'Pomme', b: '  ' },
        _source: { title: '<b>Favourite</b> fruit', buttonText: 'Next', choices: { a: 'Apple' } }
      },
      // Saved before sources were recorded
      '@form': { closedFormTitle: 'Fermé' }
    }
  )

  expect(sections.map(s => s.id)).toEqual(['group', 'fruit', '@form'])
  expect(sections[0].rows).toMatchObject([
    { key: 'title', rich: true, source: 'Your details', value: '', status: 'missing' }
  ])
  expect(sections[1].rows).toMatchObject([
    { key: 'title', rich: true, value: '<b>Préféré</b> fruit', status: 'current' },
    // Translated from 'Next', which has since become 'Continue'
    {
      key: 'buttonText',
      rich: false,
      source: 'Continue',
      value: 'Continuer',
      translatedFrom: 'Next',
      status: 'outdated'
    },
    { key: 'choices', itemId: 'a', source: 'Apple', value: 'Pomme', status: 'current' },
    { key: 'choices', itemId: 'b', source: 'Banana', value: '', status: 'missing' }
  ])
  expect(sections[2].rows).toMatchObject([
    { id: '@form', key: 'closedFormTitle', value: 'Fermé', status: 'current' },
    { id: '@form', key: 'submitButtonText', source: 'Get my estimate', status: 'missing' }
  ])
  expect(countUntranslated(sections)).toBe(4)
  expect(getTranslationSections(fields, undefined, undefined).map(s => s.id)).toEqual([
    'group',
    'fruit'
  ])
})

test('only an enabled, nonblank submit label is listed, even if a translation exists', () => {
  const entries = { '@form': { submitButtonText: 'Envoyer' } }
  for (const settings of [
    { submitButtonText: 'Send' },
    { enableSubmitButtonText: false, submitButtonText: 'Send' },
    { enableSubmitButtonText: true, submitButtonText: '   ' }
  ]) {
    expect(getTranslationSections([], settings, entries)).toEqual([])
  }
})

test('a saved string is stored with the text it translates, like the server stores it', () => {
  const [, fruit] = getTranslationSections(fields, undefined, undefined)
  const [title, buttonText, apple] = fruit.rows
  let entries = setTranslationValue(undefined, title, '<b>Préféré</b>')

  entries = setTranslationValue(entries, apple, 'Pomme')
  entries = setTranslationValue(entries, buttonText, 'Continuer')

  expect(entries).toEqual({
    fruit: {
      title: '<b>Préféré</b>',
      buttonText: 'Continuer',
      choices: { a: 'Pomme' },
      _source: {
        title: '<b>Favourite</b> fruit',
        buttonText: 'Continue',
        choices: { a: 'Apple' }
      }
    }
  })

  // Clearing keeps the source, as the server does
  expect(setTranslationValue(entries, apple, '')).toMatchObject({
    fruit: { choices: { a: null }, _source: { choices: { a: 'Apple' } } }
  })
  // A shown translation now reads as current
  const [, saved] = getTranslationSections(fields, undefined, entries)
  expect(saved.rows.map(r => r.status)).toEqual(['current', 'current', 'current', 'missing'])
})

// locale-coverage.test.ts holds the other languages to the English strings
test('every text that can be translated has a label', () => {
  const keys = [
    ...RICH_TRANSLATION_KEYS,
    ...TEXT_TRANSLATION_KEYS,
    ...VALIDATION_TRANSLATION_KEYS,
    ...LIST_TRANSLATION_KEYS,
    ...FORM_TRANSLATION_KEYS
  ]

  expect(Object.keys(en.form.builder.translations.keys).sort()).toEqual([...keys].sort())
})
