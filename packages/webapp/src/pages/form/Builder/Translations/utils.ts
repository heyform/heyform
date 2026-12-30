import type { FormField, FormSettings } from '@heyform-inc/shared-types-enums'

import {
  FORM_TRANSLATION_ID,
  RICH_TRANSLATION_KEYS,
  type TranslationSource,
  flattenFields,
  getFieldTranslationSource,
  getFormTranslationSource,
  htmlUtils,
  isRichChoice
} from '@heyform-inc/answer-utils'

// missing: no translation yet. outdated: translated from text that has since changed, so the
// form shows the original text instead. current: shown on the form.
export type TranslationStatus = 'missing' | 'outdated' | 'current'

export interface TranslationRow {
  // A field id, or FORM_TRANSLATION_ID for the form's own texts
  id: string
  key: string
  // The choice, row or column, for keys that hold a list
  itemId?: string
  rich: boolean
  // Rich text that can only hold links, such as a choice's label
  linkOnly?: boolean
  // The text to translate, and its translation; HTML for rich text
  source: string
  value: string
  // The text an outdated translation was made from
  translatedFrom?: string
  status: TranslationStatus
}

export interface TranslationSection {
  id: string
  // Undefined for the form's own texts
  field?: FormField
  rows: TranslationRow[]
}

const RICH_KEYS: readonly string[] = RICH_TRANSLATION_KEYS

function isPlainObject(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function toText(value: unknown): string {
  if (Array.isArray(value)) {
    return htmlUtils.serialize(value)
  }

  return typeof value === 'string' ? value : ''
}

function getRows(
  id: string,
  source: TranslationSource,
  entry: unknown,
  field?: FormField
): TranslationRow[] {
  const values = isPlainObject(entry) ? entry : {}
  const sources = isPlainObject(values._source) ? values._source : {}
  const rows: TranslationRow[] = []

  function add(
    key: string,
    text: string,
    value: unknown,
    translatedFrom: unknown,
    itemId?: string
  ) {
    const linkOnly = !!field && key === 'choices' && isRichChoice(field, itemId)
    const rich = linkOnly || RICH_KEYS.includes(key)
    const translation = toText(value)
    const empty = rich ? !htmlUtils.plain(translation).trim() : !translation.trim()
    const outdated = typeof translatedFrom === 'string' && translatedFrom !== text

    rows.push({
      id,
      key,
      itemId,
      rich,
      ...(linkOnly ? { linkOnly } : {}),
      source: text,
      value: empty ? '' : translation,
      translatedFrom: outdated ? (translatedFrom as string) : undefined,
      status: empty ? 'missing' : outdated ? 'outdated' : 'current'
    })
  }

  Object.entries(source).forEach(([key, text]) => {
    if (isPlainObject(text)) {
      Object.entries(text).forEach(([itemId, label]) => {
        add(
          key,
          label as string,
          isPlainObject(values[key]) ? values[key][itemId] : undefined,
          isPlainObject(sources[key]) ? sources[key][itemId] : undefined,
          itemId
        )
      })
    } else {
      add(key, text as string, values[key], sources[key])
    }
  })

  return rows
}

// Every text a respondent reads, by field in the builder's order (a group, then its questions),
// then the form's own texts, each with its translation in one language.
export function getTranslationSections(
  fields: FormField[] | undefined,
  settings: FormSettings | undefined,
  entries: Record<string, unknown> | undefined
): TranslationSection[] {
  const sections: TranslationSection[] = []

  flattenFields(fields, true).forEach(field => {
    const rows = getRows(field.id, getFieldTranslationSource(field), entries?.[field.id], field)

    if (rows.length > 0) {
      sections.push({ id: field.id, field, rows })
    }
  })

  const formSource = getFormTranslationSource(undefined, settings)[FORM_TRANSLATION_ID]
  if (formSource) {
    const rows = getRows(FORM_TRANSLATION_ID, formSource, entries?.[FORM_TRANSLATION_ID])
    sections.push({ id: FORM_TRANSLATION_ID, rows })
  }

  return sections
}

// A language's translations with one string saved, as the server stores it: the value with the
// text it translates, or null when cleared. Rich text stays HTML here; the renderer accepts both.
export function setTranslationValue(
  entries: Record<string, unknown> | undefined,
  row: Pick<TranslationRow, 'id' | 'key' | 'itemId' | 'source'>,
  value: string
): Record<string, unknown> {
  const entry: Record<string, any> = isPlainObject(entries?.[row.id])
    ? { ...(entries![row.id] as Record<string, any>) }
    : {}
  const sources: Record<string, any> = isPlainObject(entry._source) ? { ...entry._source } : {}
  const stored = value || null

  if (row.itemId) {
    entry[row.key] = {
      ...(isPlainObject(entry[row.key]) ? entry[row.key] : {}),
      [row.itemId]: stored
    }

    if (stored !== null) {
      sources[row.key] = {
        ...(isPlainObject(sources[row.key]) ? sources[row.key] : {}),
        [row.itemId]: row.source
      }
    }
  } else {
    entry[row.key] = stored

    if (stored !== null) {
      sources[row.key] = row.source
    }
  }

  entry._source = sources

  return { ...entries, [row.id]: entry }
}

// How many strings of a language still need a translation, for the language picker
export function countUntranslated(sections: TranslationSection[]): number {
  return sections.reduce(
    (count, section) => count + section.rows.filter(row => row.status !== 'current').length,
    0
  )
}
