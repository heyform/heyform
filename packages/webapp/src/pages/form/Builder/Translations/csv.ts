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

function locale(language: string): string {
  const code = language.toLowerCase()
  return code === 'en' ? 'en-us' : code
}

function rowId(row: TranslationRow): string {
  return JSON.stringify([row.id, row.key, row.itemId])
}

function columnRows(column: TranslationCSVColumn): TranslationRow[] {
  return column.sections.flatMap(section => section.rows)
}

function indexRows(column: TranslationCSVColumn) {
  return new Map(columnRows(column).map(row => [rowId(row), row]))
}

export function toTranslationCSV(columns: TranslationCSVColumn[]): string {
  const [primary, ...targets] = columns
  if (!primary) {
    throw new TranslationCSVError('The file needs an original language')
  }
  const rows = [columns.map(column => `${column.label} (${locale(column.language)})`)]
  const translations = targets.map(indexRows)

  for (const row of columnRows(primary)) {
    const id = rowId(row)
    rows.push([row.source, ...translations.map(target => target.get(id)?.value ?? '')])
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

// The first column identifies the original text. Target columns are matched by locale so
// translators can move or omit them without sending edits to the wrong language.
export function readTranslationCSV(
  text: string,
  columns: TranslationCSVColumn[]
): TranslationImport {
  const [header, ...lines] = parseCSV(text)
  const [primary, ...targets] = columns
  const locales = (header ?? []).map(value => /\(([^()]+)\)\s*$/.exec(value)?.[1].toLowerCase())
  if (
    !primary ||
    locales[0] !== locale(primary.language) ||
    new Set(locales).size !== locales.length
  ) {
    throw new TranslationCSVError(
      'The file needs a unique column per language, starting with the original language'
    )
  }

  const targetColumns = locales.slice(1).map(code => {
    const column = targets.find(target => locale(target.language) === code)
    if (!column) {
      throw new TranslationCSVError('Unrecognized translation language')
    }
    return { language: column.language, rows: indexRows(column) }
  })

  const sourceRows = columnRows(primary)
  const sources = lines.map(cells => restore(cells[0]))
  const inOrder =
    sources.length === sourceRows.length &&
    sources.every((source, index) => source === sourceRows[index].source)

  // Position distinguishes identical originals only while the complete source sequence matches.
  const originals = new Map<string, string | null>()
  if (!inOrder) {
    for (const row of sourceRows) {
      originals.set(row.source, originals.has(row.source) ? null : rowId(row))
    }
    const seen = new Set<string>()
    for (const source of sources) {
      if (seen.has(source)) {
        originals.set(source, null)
      }
      seen.add(source)
    }
  }

  const changes: TranslationImport['changes'] = []
  let unknown = 0
  for (const [line, cells] of lines.entries()) {
    if (cells.length > header.length) {
      throw new TranslationCSVError('A row contains more cells than the header')
    }
    const id = inOrder ? rowId(sourceRows[line]) : originals.get(sources[line])
    if (!id) {
      unknown++
      continue
    }

    targetColumns.forEach(({ language, rows }, index) => {
      const row = rows.get(id)
      const raw = cells[index + 1]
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
