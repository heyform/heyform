import { CHOICES_FIELD_KINDS, FormField } from '@heyform-inc/shared-types-enums'

import { flattenFields, htmlUtils } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

export const TRANSLATION_LANGUAGE_NAMES = {
  de: 'German',
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  it: 'Italian',
  ja: 'Japanese',
  pl: 'Polish',
  'pt-br': 'Brazilian Portuguese',
  tr: 'Turkish',
  'zh-cn': 'Simplified Chinese',
  'zh-tw': 'Traditional Chinese'
} as const

export const SUPPORTED_TRANSLATION_LANGUAGES = Object.keys(TRANSLATION_LANGUAGE_NAMES)

export function normalizeTranslationLanguages(languages: unknown): string[] {
  if (!Array.isArray(languages)) {
    return []
  }

  const supported = new Set(SUPPORTED_TRANSLATION_LANGUAGES)

  return Array.from(
    new Set(
      languages
        .filter((language): language is string => typeof language === 'string')
        .map(language => language.trim().toLowerCase())
        .filter(language => supported.has(language))
    )
  )
}

export interface FieldTranslationSource {
  title?: string
  description?: string
  choices?: Record<string, string>
}

// The text the translation job sends, keyed by field id: each field's title and description as
// HTML, and the labels of its choices. Questions inside a group are included, because the
// renderer shows them with their own translations.
export function getFormTranslationSource(
  fields?: FormField[]
): Record<string, FieldTranslationSource> {
  const source: Record<string, FieldTranslationSource> = {}

  flattenFields(fields, true).forEach(f => {
    const entry: FieldTranslationSource = {}

    if (helper.isValid(f.title)) {
      entry.title = htmlUtils.serialize(f.title as string[])
    }

    if (helper.isValid(f.description)) {
      entry.description = htmlUtils.serialize(f.description as string[])
    }

    if (CHOICES_FIELD_KINDS.includes(f.kind) && helper.isValidArray(f.properties?.choices)) {
      entry.choices = f.properties!.choices!.reduce(
        (prev, next) => ({ ...prev, [next.id]: next.label }),
        {} as Record<string, string>
      )
    }

    if (Object.keys(entry).length > 0) {
      source[f.id] = entry
    }
  })

  return source
}

// The translations a publish makes outdated, as updates that clear them: for each language,
// every translated field whose title, description or choices changed. A cleared field shows the
// new primary-language text until the translation job runs again, rather than the old question.
export function getOutdatedTranslationUpdates(
  previousFields: FormField[] | undefined,
  nextFields: FormField[] | undefined,
  translations: Record<string, Record<string, unknown> | undefined> | undefined
): Record<string, null> {
  const previous = getFormTranslationSource(previousFields)
  const next = getFormTranslationSource(nextFields)
  // Includes a field whose text was all removed, which has no entry in `next`
  const changed = Object.keys(previous).filter(
    id => JSON.stringify(previous[id]) !== JSON.stringify(next[id])
  )
  const updates: Record<string, null> = {}

  Object.entries(translations || {}).forEach(([language, fields]) => {
    changed.forEach(id => {
      if (fields?.[id]) {
        updates[`translations.${language}.${id}`] = null
      }
    })
  })

  return updates
}
