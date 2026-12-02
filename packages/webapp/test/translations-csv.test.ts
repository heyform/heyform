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

test('a language exports as one row per text, quoted where needed, and reads back unchanged', () => {
  const sections = getTranslationSections(fields, settings, {
    fruit: {
      title: [['b', ['Préféré']], ' fruit'],
      choices: { a: 'Pomme' },
      _source: { title: '<b>Favourite</b> fruit, please', choices: { a: '=SUM(1,2)' } }
    }
  })
  const csv = toTranslationCSV(sections, () => 'Favourite fruit, please')

  expect(csv.charAt(0)).toBe('﻿')

  const rows = parseCSV(csv)

  expect(rows).toEqual([
    ['id', 'key', 'item', 'question', 'original', 'translation'],
    [
      'fruit',
      'title',
      '',
      'Favourite fruit, please',
      '<b>Favourite</b> fruit, please',
      '<b>Préféré</b> fruit'
    ],
    // A cell a spreadsheet would run as a formula starts with an apostrophe
    ['fruit', 'choices', 'a', 'Favourite fruit, please', "'=SUM(1,2)", 'Pomme'],
    ['fruit', 'choices', 'b', 'Favourite fruit, please', 'Banana "split"', ''],
    // So does the closed message's id; import removes the apostrophe again
    ["'@form", 'closedFormTitle', '', '', 'Closed\nfor now', '']
  ])

  // The same file imported back changes nothing
  expect(readTranslationCSV(csv, sections)).toEqual({ changes: [], unknown: 0 })
})

test('an import saves what changed, in any row order, and skips texts the form lacks', () => {
  const sections = getTranslationSections(fields, settings, {
    fruit: { choices: { a: 'Pomme' } }
  })
  const csv = [
    'translation,key,id,item',
    "'=1+1,choices,fruit,b",
    ',choices,fruit,a',
    'Fermé,closedFormTitle,@form,',
    'Old,title,deleted-question,',
    '"<p><br></p>",title,fruit,'
  ].join('\n')

  const { changes, unknown } = readTranslationCSV(csv, sections)

  expect(changes.map(({ row, value }) => [row.id, row.key, row.itemId, value])).toEqual([
    // The apostrophe a spreadsheet keeps in front of a formula is removed
    ['fruit', 'choices', 'b', '=1+1'],
    // Cleared
    ['fruit', 'choices', 'a', ''],
    ['@form', 'closedFormTitle', undefined, 'Fermé']
  ])
  // An empty rich text title isn't a change from no title
  expect(unknown).toBe(1)
})

test('an outdated translation exported and imported unchanged stays outdated', () => {
  const sections = getTranslationSections(fields, undefined, {
    fruit: { title: ['Ancien titre'], _source: { title: 'Old title' } }
  })

  expect(sections[0].rows[0].status).toBe('outdated')
  expect(
    readTranslationCSV(
      toTranslationCSV(sections, () => ''),
      sections
    ).changes
  ).toEqual([])
})

test('a file without the needed columns is refused', () => {
  const sections = getTranslationSections(fields, undefined, undefined)

  expect(() => readTranslationCSV('name,value\nx,y', sections)).toThrow(TranslationCSVError)
  expect(() => readTranslationCSV('', sections)).toThrow(TranslationCSVError)
})

test('CSV parsing follows RFC 4180', () => {
  expect(parseCSV('a,"b,c","d ""e""",\r\n"multi\nline",x,,\n\n')).toEqual([
    ['a', 'b,c', 'd "e"', ''],
    ['multi\nline', 'x', '', '']
  ])
})

test('values that start with an apostrophe or a space read back exactly', () => {
  const sections = getTranslationSections(fields, settings, {
    fruit: {
      title: [' Bonjour '],
      choices: { a: "'=1+1", b: "'quoted" },
      _source: { title: 'Old title', choices: { a: '=SUM(1,2)', b: 'Banana "split"' } }
    }
  })
  const csv = toTranslationCSV(sections, () => '')

  expect(parseCSV(csv)[2][5]).toBe("''=1+1")
  expect(readTranslationCSV(csv, sections)).toEqual({ changes: [], unknown: 0 })
  // The title stays outdated, untouched
  expect(sections[0].rows[0].status).toBe('outdated')
})
