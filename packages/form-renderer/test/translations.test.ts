import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import { getRespondentFields } from '../src/utils'

const question = (id: string): FormField => ({
  id,
  kind: FieldKindEnum.SHORT_TEXT,
  title: [`${id} title`],
  description: [`${id} description`]
})

test('questions inside a group show their translation too', () => {
  const fields: FormField[] = [
    question('top'),
    {
      id: 'group',
      kind: FieldKindEnum.GROUP,
      title: ['group title'],
      properties: { fields: [question('nested'), question('untranslated')] }
    }
  ]
  const translations = {
    top: { title: ['top fr'] },
    group: { title: ['group fr'] },
    nested: { title: ['nested fr'], description: ['nested description fr'] }
  }

  const { allFields } = getRespondentFields(structuredClone(fields), translations)
  const byId = Object.fromEntries(allFields.map(f => [f.id, f]))

  expect(byId.top.title).toBe('top fr')
  expect(byId.top.description).toBe('top description')
  expect(byId.group.title).toBe('group fr')
  expect(byId.nested.title).toBe('nested fr')
  expect(byId.nested.description).toBe('nested description fr')
  // A question without a translation keeps the primary language's text
  expect(byId.untranslated.title).toBe('untranslated title')
})

test('choices, button text, scale labels and matrix labels are translated too', () => {
  const fields: FormField[] = [
    {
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
    },
    {
      id: 'scale',
      kind: FieldKindEnum.OPINION_SCALE,
      title: ['How likely?'],
      properties: { leftLabel: 'Unlikely', rightLabel: 'Likely' }
    },
    {
      id: 'matrix',
      kind: FieldKindEnum.CHOICE_MATRIX,
      title: ['Rate'],
      properties: {
        matrixRows: [{ id: 'r1', label: 'Speed' }],
        matrixColumns: [{ id: 'c1', label: 'Good' }]
      }
    }
  ]
  const translations = {
    fruit: {
      title: ['Fruits'],
      buttonText: 'Continuer',
      choices: { a: 'Pomme', b: 'Banane' },
      // Banana was renamed after it was translated, so its old translation isn't shown
      _source: {
        title: 'Fruit',
        buttonText: 'Continue',
        choices: { a: 'Apple', b: 'Plantain' }
      }
    },
    scale: { leftLabel: 'Peu probable', rightLabel: 'Probable' },
    matrix: { matrixRows: { r1: 'Vitesse' }, matrixColumns: { c1: 'Bien' } }
  }

  const { allFields } = getRespondentFields(structuredClone(fields), translations)
  const byId = Object.fromEntries(allFields.map(f => [f.id, f]))

  expect(byId.fruit.title).toBe('Fruits')
  expect(byId.fruit.properties?.buttonText).toBe('Continuer')
  expect(byId.fruit.properties?.choices?.map(c => c.label)).toEqual(['Pomme', 'Banana'])
  expect(byId.scale.properties).toMatchObject({ leftLabel: 'Peu probable', rightLabel: 'Probable' })
  expect(byId.matrix.properties?.matrixRows?.[0].label).toBe('Vitesse')
  expect(byId.matrix.properties?.matrixColumns?.[0].label).toBe('Bien')
})

test('a title changed after it was translated shows the current title', () => {
  const { allFields } = getRespondentFields(
    [{ id: 'q', kind: FieldKindEnum.SHORT_TEXT, title: ['Your full name'] }],
    { q: { title: ['Votre nom'], _source: { title: 'Your name' } } }
  )

  expect(allFields[0].title).toBe('Your full name')
})

test('the same fields can be shown in one language, then another', () => {
  const fields: FormField[] = [
    {
      id: 'fruit',
      kind: FieldKindEnum.MULTIPLE_CHOICE,
      title: ['Fruit'],
      properties: { buttonText: 'Continue', choices: [{ id: 'a', label: 'Apple' }] }
    }
  ]
  const fr = {
    fruit: {
      title: ['Fruits'],
      buttonText: 'Continuer',
      choices: { a: 'Pomme' },
      _source: { title: 'Fruit', buttonText: 'Continue', choices: { a: 'Apple' } }
    }
  }
  const de = {
    fruit: {
      title: ['Obst'],
      buttonText: 'Weiter',
      choices: { a: 'Apfel' },
      _source: { title: 'Fruit', buttonText: 'Continue', choices: { a: 'Apple' } }
    }
  }

  expect(getRespondentFields(fields, fr).allFields[0].properties?.choices?.[0].label).toBe('Pomme')

  const german = getRespondentFields(fields, de).allFields[0]

  expect(german.title).toBe('Obst')
  expect(german.properties?.buttonText).toBe('Weiter')
  expect(german.properties?.choices?.[0].label).toBe('Apfel')
  // The form's own fields are left as they were
  expect(fields[0].title).toEqual(['Fruit'])
  expect(fields[0].properties?.choices?.[0].label).toBe('Apple')
})
