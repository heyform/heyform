import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import {
  FORM_TRANSLATION_ID,
  applyFieldTranslation,
  applyFormTranslation,
  getFormTranslationSource
} from '../src'

const choice: FormField = {
  id: 'fruit',
  kind: FieldKindEnum.MULTIPLE_CHOICE,
  title: ['Fruit'],
  properties: {
    buttonText: 'Continue',
    choices: [
      { id: 'a', label: 'Apple' },
      { id: 'b', label: 'Banana' }
    ]
  }
}
const scale: FormField = {
  id: 'scale',
  kind: FieldKindEnum.OPINION_SCALE,
  title: ['How likely?'],
  properties: { leftLabel: 'Unlikely', rightLabel: 'Likely', centerLabel: '  ' }
}
const matrix: FormField = {
  id: 'matrix',
  kind: FieldKindEnum.CHOICE_MATRIX,
  title: ['Rate'],
  properties: {
    matrixRows: [{ id: 'r1', label: 'Speed' }],
    matrixColumns: [{ id: 'c1', label: 'Good' }]
  }
}
const yesNo: FormField = {
  id: 'yn',
  kind: FieldKindEnum.YES_NO,
  title: ['Agree?'],
  properties: {
    choices: [
      { id: 'y', label: 'Yes' },
      { id: 'n', label: 'No' }
    ]
  }
}

test('collects every text a respondent reads, including inside groups', () => {
  const group: FormField = {
    id: 'group',
    kind: FieldKindEnum.GROUP,
    title: ['Group'],
    properties: { fields: [choice] }
  }

  expect(
    getFormTranslationSource(
      [group, scale, matrix, yesNo, { id: 'blank', kind: FieldKindEnum.SHORT_TEXT }],
      {
        closedFormTitle: 'Closed',
        closedFormDescription: ''
      }
    )
  ).toEqual({
    group: { title: 'Group' },
    fruit: {
      title: 'Fruit',
      buttonText: 'Continue',
      choices: { a: 'Apple', b: 'Banana' }
    },
    scale: { title: 'How likely?', leftLabel: 'Unlikely', rightLabel: 'Likely' },
    matrix: { title: 'Rate', matrixRows: { r1: 'Speed' }, matrixColumns: { c1: 'Good' } },
    // Yes/No choices are identified by their label, so only the title is translated
    yn: { title: 'Agree?' },
    [FORM_TRANSLATION_ID]: { closedFormTitle: 'Closed' }
  })
})

test('applies every translated text without changing the field', () => {
  const translated = applyFieldTranslation(choice, {
    title: ['Fruit (fr)'],
    buttonText: 'Continuer',
    choices: { a: 'Pomme', unknown: 'Ignored' }
  })

  expect(translated.title).toEqual(['Fruit (fr)'])
  expect(translated.properties?.buttonText).toBe('Continuer')
  expect(translated.properties?.choices).toEqual([
    { id: 'a', label: 'Pomme' },
    { id: 'b', label: 'Banana' }
  ])
  // The form's own field is left as it was
  expect(choice.title).toEqual(['Fruit'])
  expect(choice.properties?.choices?.[0].label).toBe('Apple')

  const labels = applyFieldTranslation(scale, { leftLabel: 'Peu probable', rightLabel: '' })
  expect(labels.properties).toMatchObject({ leftLabel: 'Peu probable', rightLabel: 'Likely' })

  const rows = applyFieldTranslation(matrix, { matrixRows: { r1: 'Vitesse' } })
  expect(rows.properties?.matrixRows).toEqual([{ id: 'r1', label: 'Vitesse' }])
  expect(rows.properties?.matrixColumns).toEqual([{ id: 'c1', label: 'Good' }])
})

test('a translation of text that has since changed shows the current text', () => {
  const translated = applyFieldTranslation(choice, {
    title: ['Fruit (fr)'],
    buttonText: 'Continuer',
    choices: { a: 'Pomme', b: 'Banane' },
    _source: {
      title: 'Fruits',
      buttonText: 'Continue',
      choices: { a: 'Apple', b: 'Plantain' }
    }
  })

  expect(translated.title).toEqual(['Fruit'])
  expect(translated.properties?.buttonText).toBe('Continuer')
  expect(translated.properties?.choices).toEqual([
    { id: 'a', label: 'Pomme' },
    { id: 'b', label: 'Banana' }
  ])
})

test('a value saved before sources were recorded still shows beside ones that record theirs', () => {
  const translated = applyFieldTranslation(choice, {
    title: ['Fruit (fr)'],
    buttonText: 'Continuer',
    choices: { a: 'Pomme', b: 'Banane' },
    // Only the title was translated since sources were recorded
    _source: { title: 'Fruit' }
  })

  expect(translated.title).toEqual(['Fruit (fr)'])
  expect(translated.properties?.buttonText).toBe('Continuer')
  expect(translated.properties?.choices?.map(c => c.label)).toEqual(['Pomme', 'Banane'])
})

test('cleared, missing and malformed translations keep the field as it is', () => {
  expect(applyFieldTranslation(choice, null)).toBe(choice)
  expect(applyFieldTranslation(choice, 'x')).toBe(choice)
  expect(applyFieldTranslation(choice, { title: null, choices: null })).toEqual(choice)
  // Text the field doesn't have isn't added
  expect(applyFieldTranslation(scale, { centerLabel: 'Neutre' }).properties?.centerLabel).toBe('  ')
})

test('the closed message follows the same rule', () => {
  const settings = { closedFormTitle: 'Closed', closedFormDescription: 'Come back later' }

  expect(
    applyFormTranslation(settings, {
      closedFormTitle: 'Fermé',
      closedFormDescription: 'Revenez plus tard',
      _source: { closedFormTitle: 'Closed', closedFormDescription: 'Back soon' }
    })
  ).toEqual({ closedFormTitle: 'Fermé', closedFormDescription: 'Come back later' })
  expect(applyFormTranslation(settings, undefined)).toBe(settings)
})

test('form translation uses only an enabled submit label with text', () => {
  const settings = { submitButtonText: '  Get my estimate  ' }
  const entry = {
    submitButtonText: 'Recevoir mon estimation',
    _source: { submitButtonText: 'Get my estimate' }
  }
  const enabled = { ...settings, enableSubmitButtonText: true }

  expect(getFormTranslationSource([], enabled)).toEqual({
    '@form': { submitButtonText: 'Get my estimate' }
  })
  expect(applyFormTranslation(enabled, entry)?.submitButtonText).toBe(entry.submitButtonText)

  for (const inactive of [
    settings,
    { ...settings, enableSubmitButtonText: false },
    { ...enabled, submitButtonText: '  ' }
  ]) {
    expect(getFormTranslationSource([], inactive)).toEqual({})
    expect(applyFormTranslation(inactive, entry)).toBe(inactive)
  }
})

test("the builder's HTML and the saved title give the same source", () => {
  const saved = getFormTranslationSource([
    { id: 'q', kind: FieldKindEnum.SHORT_TEXT, title: ['Hello', ['br', []], 'world'] }
  ])
  const edited = getFormTranslationSource([
    { id: 'q', kind: FieldKindEnum.SHORT_TEXT, title: 'Hello<br>world' }
  ])

  expect(edited).toEqual(saved)
})
