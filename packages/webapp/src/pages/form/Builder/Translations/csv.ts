import type { TranslationRow, TranslationSection } from './utils'
import { htmlUtils } from '@heyform-inc/answer-utils'

export interface TranslationCSVColumn {
  language: string
  label: string
  sections: TranslationSection[]
}

export interface TranslationImport {
  changes: Array<{ language: string; row: TranslationRow; value: string }>
  unknown: number
}

export class TranslationCSVError extends Error {}

// Spreadsheets run a cell that starts with one of these as a formula. Such a cell is written
// with a leading apostrophe, which spreadsheets hide. So that import can always remove exactly
// one, a value that already starts with an apostrophe gets one too.
const ESCAPED_PREFIXES = ['=', '+', '-', '@', "'"]

function neutralize(value: string): string {
  return ESCAPED_PREFIXES.includes(value.charAt(0)) ? `'${value}` : value
}

function restore(value: string): string {
  return value.charAt(0) === "'" && ESCAPED_PREFIXES.includes(value.charAt(1))
    ? value.slice(1)
    : value
}

function cell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

const KEY_HEADER = 'Key'

function locale(language: string): string {
  const code = language.toLowerCase()
  return code === 'en' ? 'en-us' : code
}

// Says which text a row holds: field, key and, for lists, the item. A slash or percent sign in
// an id is escaped, so two rows can't share a key.
function rowKey(row: TranslationRow): string {
  return [row.id, row.key, row.itemId]
    .filter(Boolean)
    .map(part => part!.replace(/%/g, '%25').replace(/\//g, '%2F'))
    .join('/')
}

function columnRows(column: TranslationCSVColumn): TranslationRow[] {
  return column.sections.flatMap(section => section.rows)
}

function indexRows(column: TranslationCSVColumn) {
  return new Map(columnRows(column).map(row => [rowKey(row), row]))
}

// Spreadsheets may save a line break inside a cell as CRLF
function sameText(a: string, b: string): boolean {
  return a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n')
}

export function toTranslationCSV(columns: TranslationCSVColumn[]): string {
  const [primary, ...targets] = columns
  if (!primary) {
    throw new TranslationCSVError('The file needs an original language')
  }
  const rows = [
    [KEY_HEADER, ...columns.map(column => `${column.label} (${locale(column.language)})`)]
  ]
  const translations = targets.map(indexRows)

  for (const row of columnRows(primary)) {
    const key = rowKey(row)
    rows.push([key, row.source, ...translations.map(target => target.get(key)?.value ?? '')])
  }

  return (
    '\uFEFF' +
    rows.map(row => row.map(value => cell(neutralize(value))).join(',')).join('\r\n') +
    '\r\n'
  )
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

  if (quoted) {
    throw new TranslationCSVError('Unclosed quoted field')
  }

  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows.filter(cells => cells.some(value => value !== ''))
}

// Rows are matched by their key, so translators can sort, filter or drop rows, and texts that
// repeat across questions ("Yes", "No") each keep their own translation. A row whose original no
// longer matches the form's text was translated from an older version, so it's skipped. Target
// columns are matched by locale, so they can be moved or omitted.
export function readTranslationCSV(
  text: string,
  columns: TranslationCSVColumn[]
): TranslationImport {
  const [header = [], ...lines] = parseCSV(text)
  const [primary, ...targets] = columns
  const locales = header.slice(1).map(value => /\(([^()]+)\)\s*$/.exec(value)?.[1].toLowerCase())
  if (
    !primary ||
    header[0]?.trim().toLowerCase() !== KEY_HEADER.toLowerCase() ||
    locales[0] !== locale(primary.language) ||
    new Set(locales).size !== locales.length
  ) {
    throw new TranslationCSVError(
      'The file needs a key column, then a unique column per language starting with the original'
    )
  }

  const targetColumns = locales.slice(1).map(code => {
    const column = targets.find(target => locale(target.language) === code)
    if (!column) {
      throw new TranslationCSVError('Unrecognized translation language')
    }
    return { language: column.language, rows: indexRows(column) }
  })
  const originals = indexRows(primary)

  const changes: TranslationImport['changes'] = []
  let unknown = 0
  for (const cells of lines) {
    if (cells.length > header.length) {
      throw new TranslationCSVError('A row contains more cells than the header')
    }
    const key = restore((cells[0] ?? '').trim())
    const original = originals.get(key)
    if (!original || !sameText(restore(cells[1] ?? ''), original.source)) {
      unknown++
      continue
    }

    targetColumns.forEach(({ language, rows }, index) => {
      const row = rows.get(key)
      const raw = cells[index + 2]
      if (!row || raw === undefined) {
        return
      }
      const edited = restore(raw)
      if (edited === row.value) {
        return
      }

      let value = edited.trim()
      if (row.rich) {
        value = htmlUtils.plain(edited).trim() ? htmlUtils.serialize(htmlUtils.parse(edited)) : ''
      }
      if (value !== row.value) {
        changes.push({ language, row, value })
      }
    })
  }
  return { changes, unknown }
}
