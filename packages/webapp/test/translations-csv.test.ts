import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import { getTranslationSections } from '../src/pages/form/Builder/Translations/utils'

import {
  TranslationCSVError,
  parseCSV,
  readTranslationCSV,
  toTranslationCSV
} from '../src/pages/form/Builder/Translations/csv'

const fields: FormField[] = [
  {
    id: 'fruit',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title: [['b', ['Favourite']], ' fruit, please'],
    properties: {
      choices: [
        { id: 'a', label: '=SUM(1,2)' },
        { id: 'b', label: 'Banana "split"' }
      ]
    }
  }
]
const settings = { closedFormTitle: 'Closed\nfor now' }
const columns = [
  {
    language: 'en',
    label: 'English',
    sections: getTranslationSections(fields, settings, undefined)
  },
  {
    language: 'fr',
    label: 'Français',
    sections: getTranslationSections(fields, settings, {
      fruit: {
        title: [['b', ['Préféré']], ' fruit '],
        choices: { a: "'Pomme" },
        _source: { title: 'Old title' }
      }
    })
  },
  {
    language: 'pt-BR',
    label: 'Português',
    sections: getTranslationSections(fields, settings, {
      fruit: { choices: { a: 'Maçã', b: ' Banana ' } }
    })
  }
]

test('exports originals and translations under their locale headers, without metadata', () => {
  const csv = toTranslationCSV(columns)
  expect(csv.charAt(0)).toBe('\uFEFF')
  expect(parseCSV(csv)).toEqual([
    ['English (en-us)', 'Français (fr)', 'Português (pt-br)'],
    ['<b>Favourite</b> fruit, please', '<b>Préféré</b> fruit ', ''],
    ["'=SUM(1,2)", "''Pomme", 'Maçã'],
    ['Banana "split"', '', ' Banana '],
    ['Closed\nfor now', '', '']
  ])
  expect(columns[1].sections[0].rows[0].status).toBe('outdated')
  expect(readTranslationCSV(csv, columns)).toEqual({ changes: [], unknown: 0 })
})

test('maps edits to the correct locale and text after reordering and counts unknown originals', () => {
  const csv = [
    'English (en-us),Português (pt-br),Français (fr)',
    '"Closed\nfor now",Fechado,Fermé',
    '"Banana ""split""",\',\'=1+1',
    '"\'=SUM(1,2)",Maçã,',
    'Old title,Velho,Vieux'
  ].join('\r\n')
  const { changes, unknown } = readTranslationCSV(csv, columns)
  expect(
    changes.map(({ language, row, value }) => [language, row.id, row.key, row.itemId, value])
  ).toEqual([
    ['pt-BR', '@form', 'closedFormTitle', undefined, 'Fechado'],
    ['fr', '@form', 'closedFormTitle', undefined, 'Fermé'],
    ['pt-BR', 'fruit', 'choices', 'b', "'"],
    ['fr', 'fruit', 'choices', 'b', '=1+1'],
    ['fr', 'fruit', 'choices', 'a', '']
  ])
  expect(unknown).toBe(1)
})

test('clears only explicitly present empty cells, including in partial files', () => {
  const csv = 'English (en-us),Français (fr),Português (pt-br)\n"\'=SUM(1,2)",'
  expect(readTranslationCSV(csv, columns)).toEqual({
    changes: [{ language: 'fr', row: columns[1].sections[0].rows[1], value: '' }],
    unknown: 0
  })
  expect(
    readTranslationCSV('English (en-us),Français (fr)\n"\'=SUM(1,2)"', columns).changes
  ).toEqual([])
  expect(() => readTranslationCSV(csv + '"', columns)).toThrow(TranslationCSVError)
})

test('skips every ambiguous row when the file or the form repeats a source', () => {
  const csv = 'English (en-us),Français (fr)\n"\'=SUM(1,2)",Premier\n"\'=SUM(1,2)",Dernier'
  expect(readTranslationCSV(csv, columns)).toEqual({ changes: [], unknown: 2 })

  const sections = getTranslationSections(fields, { closedFormTitle: '=SUM(1,2)' }, undefined)
  expect(
    readTranslationCSV(csv.split('\n').slice(0, 2).join('\n'), [
      { ...columns[0], sections },
      columns[1]
    ])
  ).toEqual({ changes: [], unknown: 1 })
})

test('identical originals use form order only when the complete source sequence matches', () => {
  const repeated = fields.map(field => ({
    ...field,
    properties: {
      choices: [
        { id: 'a', label: 'Yes' },
        { id: 'b', label: 'Yes' }
      ]
    }
  }))
  const both = [
    {
      language: 'fr',
      label: 'French',
      sections: getTranslationSections(repeated, settings, undefined)
    },
    {
      language: 'en',
      label: 'English',
      sections: getTranslationSections(repeated, settings, {
        fruit: { choices: { a: 'One', b: 'Two' } }
      })
    }
  ]
  const csv = toTranslationCSV(both)
  expect(parseCSV(csv).slice(2, 4)).toEqual([
    ['Yes', 'One'],
    ['Yes', 'Two']
  ])
  expect(readTranslationCSV(csv, both)).toEqual({ changes: [], unknown: 0 })
  const edited = csv.replace('Yes,One', 'Yes,First').replace('Yes,Two', 'Yes,Second')
  const result = readTranslationCSV(edited, both)
  expect(result.changes.map(({ language, row, value }) => [language, row.itemId, value])).toEqual([
    ['en', 'a', 'First'],
    ['en', 'b', 'Second']
  ])
  expect(result.unknown).toBe(0)
  const reordered = edited.replace('Yes,First\r\n', '') + 'Yes,First\r\n'
  expect(readTranslationCSV(reordered, both)).toEqual({ changes: [], unknown: 2 })
  expect(readTranslationCSV(edited.replace('Yes,Second\r\n', ''), both)).toEqual({
    changes: [],
    unknown: 1
  })
})

test.each([
  '',
  'name,value',
  'Français (fr),English (en-us)',
  'English (en-us),Deutsch (de)',
  'English (en-us),Français (fr),French (fr)'
])('refuses invalid header %j', header => {
  expect(() => readTranslationCSV(header, columns)).toThrow(TranslationCSVError)
})

test('CSV parsing follows RFC 4180', () => {
  expect(parseCSV('a,"b,c","d ""e""",\r\n"multi\nline",x,,\n\n')).toEqual([
    ['a', 'b,c', 'd "e"', ''],
    ['multi\nline', 'x', '', '']
  ])
})
