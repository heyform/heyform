import type { TranslationRow, TranslationSection } from './utils'
import { FORM_TRANSLATION_ID, htmlUtils } from '@heyform-inc/answer-utils'

// A language's translations as a spreadsheet: one row per text, with the original beside it.
// `id`, `key` and `item` say which text a row is; `question` is there to read and is ignored on
// import.
export const TRANSLATION_CSV_COLUMNS = [
  'id',
  'key',
  'item',
  'question',
  'original',
  'translation'
] as const

// Spreadsheets run a cell that starts with one of these as a formula. Such a cell is written
// with a leading apostrophe, which spreadsheets hide. So that import can always remove exactly
// one, a value that already starts with an apostrophe gets one too.
const ESCAPED_PREFIXES = ['=', '+', '-', '@', "'"]

function neutralize(value: string): string {
  return ESCAPED_PREFIXES.includes(value.charAt(0)) ? `'${value}` : value
}

function restore(value: string): string {
  return value.charAt(0) === "'" ? value.slice(1) : value
}

function cell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function toTranslationCSV(
  sections: TranslationSection[],
  questionTitle: (section: TranslationSection) => string
): string {
  const lines = [TRANSLATION_CSV_COLUMNS.join(',')]

  sections.forEach(section => {
    const question = section.id === FORM_TRANSLATION_ID ? '' : questionTitle(section)

    section.rows.forEach(row => {
      lines.push(
        [row.id, row.key, row.itemId || '', question, row.source, row.value]
          .map(value => cell(neutralize(value)))
          .join(',')
      )
    })
  })

  // The byte order mark lets spreadsheets read the file as UTF-8
  return '﻿' + lines.join('\r\n') + '\r\n'
}

// RFC 4180: fields separated by commas, rows by line breaks, quotes around fields that hold
// either, and doubled quotes inside them
export function parseCSV(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  const input = text.charAt(0) === '﻿' ? text.slice(1) : text

  for (let i = 0; i < input.length; i++) {
    const char = input[i]

    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += char
      }
    } else if (char === '"' && field === '') {
      quoted = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') {
        i++
      }

      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows.filter(cells => cells.some(value => value !== ''))
}

export interface TranslationImport {
  // The texts whose translation the file changes, with their new value
  changes: Array<{ row: TranslationRow; value: string }>
  // Rows naming a text the form doesn't have, such as a deleted question
  unknown: number
}

export class TranslationCSVError extends Error {}

// The changes a file makes to a language's translations. Rows are matched by id, key and item,
// so their order doesn't matter; an empty translation clears one.
export function readTranslationCSV(
  text: string,
  sections: TranslationSection[]
): TranslationImport {
  const [header, ...lines] = parseCSV(text)
  const columns = (header || []).map(value => value.trim().toLowerCase())
  const index = Object.fromEntries(
    TRANSLATION_CSV_COLUMNS.map(name => [name, columns.indexOf(name)])
  )

  if (index.id < 0 || index.key < 0 || index.translation < 0) {
    throw new TranslationCSVError('The file needs id, key and translation columns')
  }

  const rows = new Map<string, TranslationRow>()

  sections.forEach(section =>
    section.rows.forEach(row => rows.set(`${row.id}\u0000${row.key}\u0000${row.itemId || ''}`, row))
  )

  const changes: TranslationImport['changes'] = []
  let unknown = 0

  lines.forEach(cells => {
    const raw = (name: keyof typeof index) => (index[name] >= 0 ? cells[index[name]] || '' : '')
    const get = (name: keyof typeof index) => restore(raw(name).trim())
    const row = rows.get(`${get('id')}\u0000${get('key')}\u0000${get('item')}`)

    if (!row) {
      unknown++
      return
    }

    // Rich text keeps its spaces and compares in one form, so a translation exported and
    // imported unchanged isn't a change: saving it would mark an outdated one current. With no
    // visible text it's empty. Other text is trimmed, as the editor saves it.
    let value: string

    if (row.rich) {
      const html = restore(raw('translation'))
      value = htmlUtils.plain(html).trim() ? htmlUtils.serialize(htmlUtils.parse(html)) : ''
    } else {
      value = get('translation')
    }

    if (value !== row.value) {
      changes.push({ row, value })
    }
  })

  return { changes, unknown }
}
