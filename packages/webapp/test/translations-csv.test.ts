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

test('German formal and informal columns round-trip as distinct locales', () => {
  const germanColumns = [
    // The builder labels columns with the English names
    { ...columns[0], language: 'de', label: 'German (formal)' },
    { ...columns[1], language: 'de-x-informal', label: 'German (informal)' }
  ]
  const csv = toTranslationCSV(germanColumns)
  expect(parseCSV(csv)[0]).toEqual([
    'Key',
    'German (formal) (de)',
    'German (informal) (de-x-informal)'
  ])
  expect(readTranslationCSV(csv, germanColumns)).toEqual({ changes: [], unknown: 0 })
  const edited = csv.replace('<b>Préféré</b> fruit ', 'Dein Obst')
  expect(readTranslationCSV(edited, germanColumns).changes).toEqual([
    { language: 'de-x-informal', row: germanColumns[1].sections[0].rows[0], value: 'Dein Obst' }
  ])
})

test('exports a key column, then originals and translations under their locale headers', () => {
  const csv = toTranslationCSV(columns)
  expect(csv.charAt(0)).toBe('\uFEFF')
  expect(parseCSV(csv)).toEqual([
    ['Key', 'English (en-us)', 'Français (fr)', 'Português (pt-br)'],
    ['fruit/title', '<b>Favourite</b> fruit, please', '<b>Préféré</b> fruit ', ''],
    ['fruit/choices/a', "'=SUM(1,2)", "''Pomme", 'Maçã'],
    ['fruit/choices/b', 'Banana "split"', '', ' Banana '],
    ["'@form/closedFormTitle", 'Closed\nfor now', '', '']
  ])
  expect(columns[1].sections[0].rows[0].status).toBe('outdated')
  expect(readTranslationCSV(csv, columns)).toEqual({ changes: [], unknown: 0 })
})

test('matches rows by key in any order and skips unknown keys and changed originals', () => {
  const csv = [
    'Key,English (en-us),Português (pt-br),Français (fr)',
    '\'@form/closedFormTitle,"Closed\r\nfor now",Fechado,Fermé',
    'fruit/choices/b,"Banana ""split""",\',\'=1+1',
    'fruit/choices/a,"\'=SUM(1,2)",Maçã,',
    'fruit/title,Old title,Velho,Vieux',
    'deleted/title,Gone,Ido,Parti'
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
  expect(unknown).toBe(2)
})

test('clears only explicitly present empty cells, including in partial files', () => {
  const csv = 'Key,English (en-us),Français (fr),Português (pt-br)\nfruit/choices/a,"\'=SUM(1,2)",'
  expect(readTranslationCSV(csv, columns)).toEqual({
    changes: [{ language: 'fr', row: columns[1].sections[0].rows[1], value: '' }],
    unknown: 0
  })
  expect(
    readTranslationCSV('Key,English (en-us),Français (fr)\nfruit/choices/a,"\'=SUM(1,2)"', columns)
      .changes
  ).toEqual([])
  expect(() => readTranslationCSV(csv + '"', columns)).toThrow(TranslationCSVError)
})

test('texts that repeat across questions keep their own translations', () => {
  const yesNo = (id: string, title: string): FormField => ({
    id,
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title,
    properties: {
      choices: [
        { id: `${id}-yes`, label: 'Yes' },
        { id: `${id}-no`, label: 'No' }
      ]
    }
  })
  const form = [yesNo('drive', 'Do you drive?'), yesNo('cycle', 'Do you cycle?')]
  const columnsFor = (formFields: FormField[]) => [
    {
      language: 'en',
      label: 'English',
      sections: getTranslationSections(formFields, {}, undefined)
    },
    {
      language: 'fr',
      label: 'Français',
      sections: getTranslationSections(formFields, {}, undefined)
    }
  ]
  const french: Record<string, string> = {
    'Do you drive?': 'Conduisez-vous ?',
    'Do you cycle?': 'Faites-vous du vélo ?',
    Yes: 'Oui',
    No: 'Non'
  }
  const [header, ...rows] = parseCSV(toTranslationCSV(columnsFor(form)))
  const translated = rows.map(([key, source]) => [key, source, french[source]])
  const csv = (lines: string[][]) => [header, ...lines].map(line => line.join(',')).join('\n')
  const imported = (lines: string[][], formFields = form) =>
    readTranslationCSV(csv(lines), columnsFor(formFields))

  // The translator sorts the sheet
  const sorted = [...translated].sort((a, b) => a[1].localeCompare(b[1]))
  expect(imported(sorted)).toMatchObject({ unknown: 0 })
  expect(imported(sorted).changes).toHaveLength(6)

  // The author rewords a title or adds a question after the export
  const reworded = [{ ...form[0], title: 'Do you drive a car?' }, form[1]]
  expect(imported(translated, reworded)).toMatchObject({ unknown: 1 })
  expect(imported(translated, reworded).changes).toHaveLength(5)
  const added = [...form, yesNo('walk', 'Do you walk?')]
  expect(imported(translated, added)).toMatchObject({ unknown: 0 })
  expect(
    imported(translated, added).changes.map(({ row, value }) => [row.itemId ?? row.id, value])
  ).toEqual([
    ['drive', 'Conduisez-vous ?'],
    ['drive-yes', 'Oui'],
    ['drive-no', 'Non'],
    ['cycle', 'Faites-vous du vélo ?'],
    ['cycle-yes', 'Oui'],
    ['cycle-no', 'Non']
  ])
})

test('ids that contain a slash still give each row its own key', () => {
  const tricky: FormField[] = [
    {
      id: 'q',
      kind: FieldKindEnum.MULTIPLE_CHOICE,
      title: 'Pick',
      properties: { choices: [{ id: 'title', label: 'Yes' }] }
    },
    { id: 'q/choices', kind: FieldKindEnum.SHORT_TEXT, title: 'Yes' }
  ]
  const both = ['en', 'fr'].map(language => ({
    language,
    label: language,
    sections: getTranslationSections(tricky, {}, undefined)
  }))
  const keys = parseCSV(toTranslationCSV(both))
    .slice(1)
    .map(([key]) => key)
  expect(keys).toEqual(['q/title', 'q/choices/title', 'q%2Fchoices/title'])
  const csv = 'Key,en (en-us),fr (fr)\nq/choices/title,Yes,Oui'
  expect(readTranslationCSV(csv, both).changes.map(({ row }) => [row.id, row.itemId])).toEqual([
    ['q', 'title']
  ])
})

test.each([
  '',
  'name,value',
  'English (en-us),Français (fr)',
  'Key,Français (fr),English (en-us)',
  'Key,English (en-us),Deutsch (de)',
  'Key,English (en-us),Français (fr),French (fr)'
])('refuses invalid header %j', header => {
  expect(() => readTranslationCSV(header, columns)).toThrow(TranslationCSVError)
})

test('CSV parsing follows RFC 4180', () => {
  expect(parseCSV('a,"b,c","d ""e""",\r\n"multi\nline",x,,\n\n')).toEqual([
    ['a', 'b,c', 'd "e"', ''],
    ['multi\nline', 'x', '', '']
  ])
})
