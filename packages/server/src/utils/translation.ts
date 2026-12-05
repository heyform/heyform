import { FormField, FormSettings } from '@heyform-inc/shared-types-enums'
import { BadRequestException } from '@nestjs/common'

import {
  FORM_TRANSLATION_ID,
  LIST_TRANSLATION_KEYS,
  RICH_TRANSLATION_KEYS,
  TranslationSource,
  getFormTranslationSource,
  htmlUtils
} from '@heyform-inc/answer-utils'
import { helper, parseJson } from '@heyform-inc/utils'
import type { FormModel } from '@model'

import { normalizeAIRichText } from './ai-rich-text'
import { mapToObject } from './map-to-object'

export const TRANSLATION_LANGUAGE_NAMES = {
  ar: 'Arabic',
  cs: 'Czech',
  de: 'German',
  en: 'American English',
  'en-gb': 'British English',
  es: 'Spanish',
  fr: 'French',
  id: 'Indonesian',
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
        .map(normalizeLanguageCode)
        .filter(language => supported.has(language))
    )
  )
}

// One string of a form in one language: the field (or FORM_TRANSLATION_ID), the text's key, the
// item for a list such as choices, the value to store (null clears it), and the text it
// translates.
export interface TranslatedString {
  id: string
  key: string
  itemId?: string
  value: unknown
  source: string
}

const LIST_KEYS: readonly string[] = LIST_TRANSLATION_KEYS
const RICH_KEYS: readonly string[] = RICH_TRANSLATION_KEYS
// Ids become MongoDB path segments, so only these characters are written
const PATH_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/

function isPlainObject(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function isListTranslationKey(key: string) {
  return LIST_KEYS.includes(key)
}

export function isRichTranslationKey(key: string) {
  return RICH_KEYS.includes(key)
}

export function isTranslationId(id: string) {
  return id === FORM_TRANSLATION_ID || PATH_SEGMENT.test(id)
}

// The builder's latest version of the fields, which translations are written against. Read from
// `_drafts`, because a form passed through the permission guard is a plain object without the
// model's `drafts` getter.
export function getLatestFormFields(form: { _drafts?: string; fields?: FormField[] }): FormField[] {
  if (helper.isValid(form._drafts)) {
    const drafts = parseJson(form._drafts!)

    if (helper.isValidArray(drafts)) {
      return drafts as FormField[]
    }
  }

  return form.fields || []
}

// A translated value as it is stored: rich text parsed and sanitized like a field's title, other
// text trimmed. Blank becomes null, which clears the translation. Throws on invalid rich text.
export function toStoredTranslation(key: string, value: unknown): unknown {
  if (typeof value !== 'string' || !value.trim()) {
    return null
  }

  if (isRichTranslationKey(key)) {
    const nodes = normalizeAIRichText(value)
    return nodes.length > 0 ? nodes : null
  }

  return value.trim()
}

// The text a string translates, or undefined when the form doesn't have it
export function getTranslationSourceText(
  source: Record<string, TranslationSource>,
  id: string,
  key: string,
  itemId?: string
): string | undefined {
  const text = (source[id] as Record<string, unknown> | undefined)?.[key]

  if (isListTranslationKey(key)) {
    return itemId && isPlainObject(text) && typeof text[itemId] === 'string'
      ? text[itemId]
      : undefined
  }

  return !itemId && typeof text === 'string' ? text : undefined
}

// Match the editor's missing status, including rich HTML or stored nodes with no visible text.
export function isMissingTranslation(key: string, value: unknown): boolean {
  const text = Array.isArray(value) ? htmlUtils.serialize(value) : value
  if (typeof text !== 'string' || !text.trim()) return true
  return isRichTranslationKey(key) && !htmlUtils.plain(text).trim()
}

// The strings of `source` that a language has no current translation for: missing, cleared, or
// translated from text that has since changed. A translation saved before sources were recorded
// counts as outdated, so the job records its source.
export function getPendingTranslations(
  source: Record<string, TranslationSource>,
  existing: Record<string, unknown> | undefined,
  missingOnly = false
): Record<string, TranslationSource> {
  const pending: Record<string, TranslationSource> = {}

  Object.entries(source).forEach(([id, texts]) => {
    const entry = isPlainObject(existing?.[id]) ? (existing![id] as Record<string, any>) : {}
    const sources = isPlainObject(entry._source) ? entry._source : undefined
    const result: Record<string, any> = {}

    Object.entries(texts).forEach(([key, text]) => {
      if (isPlainObject(text)) {
        const values = isPlainObject(entry[key]) ? entry[key] : {}
        const items = Object.entries(text).filter(([itemId, label]) =>
          missingOnly
            ? isMissingTranslation(key, values[itemId])
            : typeof values[itemId] !== 'string' ||
              !values[itemId].trim() ||
              sources?.[key]?.[itemId] !== label
        )

        if (items.length > 0) {
          result[key] = Object.fromEntries(items)
        }
      } else if (
        missingOnly
          ? isMissingTranslation(key, entry[key])
          : entry[key] == null ||
            entry[key] === '' ||
            (Array.isArray(entry[key]) && entry[key].length < 1) ||
            sources?.[key] !== text
      ) {
        result[key] = text
      }
    })

    if (Object.keys(result).length > 0) {
      pending[id] = result
    }
  })

  return pending
}

export function getMissingTranslationLanguages(form: FormModel): string[] {
  const source = getFormTranslationSource(getLatestFormFields(form), form.settings)
  const translations = mapToObject(form.translations)

  return getTranslationTargetLanguages(form.settings).filter(
    language => Object.keys(getPendingTranslations(source, translations[language], true)).length > 0
  )
}

// The strings of a translation the job asked for and got back, ready to store. Anything else in
// the reply is ignored, and so is a value that isn't a non-blank string.
export function getReturnedTranslations(
  requested: Record<string, TranslationSource>,
  reply: unknown
): Array<Omit<TranslatedString, 'value'> & { value: string }> {
  const strings: Array<Omit<TranslatedString, 'value'> & { value: string }> = []

  if (!isPlainObject(reply)) {
    return strings
  }

  Object.entries(requested).forEach(([id, texts]) => {
    const returned = reply[id]

    if (!isPlainObject(returned)) {
      return
    }

    Object.entries(texts).forEach(([key, text]) => {
      if (isPlainObject(text)) {
        Object.entries(text).forEach(([itemId, label]) => {
          const value = returned[key]?.[itemId]

          if (typeof value === 'string' && value.trim()) {
            strings.push({ id, key, itemId, value, source: label as string })
          }
        })
      } else if (typeof returned[key] === 'string' && returned[key].trim()) {
        strings.push({ id, key, value: returned[key], source: text as string })
      }
    })
  })

  return strings
}

// MongoDB updates that store each string's value and the text it translates, one path per
// string so other strings saved meanwhile are left alone. MongoDB can't write through a value
// that isn't an object (a translation cleared to null), so such a value is replaced whole.
export function getTranslationWriteUpdates(
  language: string,
  existing: Record<string, unknown> | undefined,
  strings: TranslatedString[]
): Record<string, unknown> {
  const base = `translations.${language}`
  const updates: Record<string, unknown> = {}

  function write(path: string[], value: unknown) {
    let node: unknown = existing

    for (let i = 0; i < path.length - 1; i++) {
      const next = isPlainObject(node) ? node[path[i]] : undefined

      if (next !== undefined && !isPlainObject(next)) {
        const key = [base, ...path.slice(0, i + 1)].join('.')
        const replacement = isPlainObject(updates[key]) ? updates[key] : {}
        let target = replacement as Record<string, any>

        path.slice(i + 1, -1).forEach(segment => {
          target[segment] = isPlainObject(target[segment]) ? target[segment] : {}
          target = target[segment]
        })
        target[path[path.length - 1]] = value
        updates[key] = replacement
        return
      }

      node = next
    }

    updates[[base, ...path].join('.')] = value
  }

  strings.forEach(({ id, key, itemId, value, source }) => {
    if (!isTranslationId(id) || (itemId !== undefined && !PATH_SEGMENT.test(itemId))) {
      return
    }

    const path = itemId ? [id, key, itemId] : [id, key]
    write(path, value)

    if (value !== null) {
      write(itemId ? [id, '_source', key, itemId] : [id, '_source', key], source)
    }
  })

  return updates
}

export interface ConditionalTranslationWrite {
  updates: Record<string, unknown>
  conditions: Record<string, unknown>
}

function valueAt(root: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (node, segment) => (isPlainObject(node) ? node[segment] : undefined),
    root
  )
}

function setAt(root: Record<string, any>, path: string[], value: unknown) {
  let node = root

  path.slice(0, -1).forEach(segment => {
    node[segment] = isPlainObject(node[segment]) ? node[segment] : {}
    node = node[segment]
  })
  node[path[path.length - 1]] = value
}

// Build guarded writes against a private snapshot so later strings can use the paths created
// by earlier ones, including when an earlier write replaced a legacy null parent.
export function createConditionalTranslationWriter(
  language: string,
  existing: Record<string, unknown> | undefined
) {
  const prefix = `translations.${language}.`
  const snapshot: Record<string, unknown> = JSON.parse(JSON.stringify(existing ?? {}))

  return (string: TranslatedString): ConditionalTranslationWrite | undefined => {
    const updates = getTranslationWriteUpdates(language, snapshot, [string])
    const conditions: Record<string, unknown> = {}

    const comparisons = []
    Object.keys(updates).forEach(key => {
      const value = valueAt(snapshot, key.slice(prefix.length).split('.'))
      if (value === undefined) {
        conditions[key] = { $exists: false }
      } else {
        // Query equality can also match an element inside an array. Compare the whole cell.
        comparisons.push({ $eq: [`$${key}`, { $literal: value }] })
      }
    })

    if (comparisons.length) conditions.$expr = { $and: comparisons }

    if (Object.keys(updates).length < 1) {
      return
    }

    Object.entries(updates).forEach(([key, value]) => {
      setAt(snapshot, key.slice(prefix.length).split('.'), JSON.parse(JSON.stringify(value)))
    })
    return { updates, conditions }
  }
}

export function getConditionalTranslationWrites(
  language: string,
  existing: Record<string, unknown> | undefined,
  strings: TranslatedString[]
): ConditionalTranslationWrite[] {
  const createWrite = createConditionalTranslationWriter(language, existing)
  return strings.map(createWrite).filter((write): write is ConditionalTranslationWrite => !!write)
}

// Translations saved before their source text was recorded can't be checked when the form is
// shown, so a publish clears each such string whose text changed: it shows the new
// primary-language text until it is translated again. A string with a recorded source is left
// as it is, and the renderer skips it while it no longer matches.
export function getOutdatedTranslationUpdates(
  previousFields: FormField[] | undefined,
  nextFields: FormField[] | undefined,
  translations: Record<string, Record<string, unknown> | undefined> | undefined
): Record<string, unknown> {
  const previous = getFormTranslationSource(previousFields)
  const next = getFormTranslationSource(nextFields)
  const changed: Array<{ id: string; key: string; itemId?: string }> = []

  // Includes text that was removed, which `next` doesn't have
  Object.entries(previous).forEach(([id, texts]) => {
    Object.entries(texts).forEach(([key, text]) => {
      const nextText = (next[id] as Record<string, any> | undefined)?.[key]

      if (isPlainObject(text)) {
        Object.entries(text).forEach(([itemId, label]) => {
          if (label !== nextText?.[itemId]) {
            changed.push({ id, key, itemId })
          }
        })
      } else if (text !== nextText) {
        changed.push({ id, key })
      }
    })
  })

  const updates: Record<string, unknown> = {}

  Object.entries(translations || {}).forEach(([language, fields]) => {
    const strings: TranslatedString[] = changed
      .filter(({ id, key, itemId }) => {
        const entry = fields?.[id]

        if (!isPlainObject(entry)) {
          return false
        }

        const value = itemId
          ? isPlainObject(entry[key])
            ? entry[key][itemId]
            : undefined
          : entry[key]
        const sources = isPlainObject(entry._source) ? entry._source : {}
        const source = itemId
          ? isPlainObject(sources[key])
            ? sources[key][itemId]
            : undefined
          : sources[key]

        return value !== undefined && value !== null && source === undefined
      })
      .map(string => ({ ...string, value: null, source: '' }))

    Object.assign(updates, getTranslationWriteUpdates(language, fields, strings))
  })

  return updates
}

// The translations the public form receives: for each of the form's languages, only the strings
// that translate the published text as it is now, without the text they were made from.
// Translations are written against the builder's drafts, so this keeps unpublished questions
// and edits out of the public payload. A string saved before sources were recorded counts as
// current, as it does in the renderer.
export function getPublicTranslations(
  translations: Record<string, unknown> | undefined,
  fields: FormField[] | undefined,
  settings: FormSettings | undefined
): Record<string, Record<string, unknown>> {
  const source = getFormTranslationSource(fields, settings)
  const languages = getTranslationTargetLanguages(settings)
  const result: Record<string, Record<string, unknown>> = {}

  languages.forEach(language => {
    const entries = (translations || {})[language]

    if (!isPlainObject(entries)) {
      return
    }

    const published: Record<string, unknown> = {}

    Object.entries(source).forEach(([id, texts]) => {
      const entry = entries[id]

      if (!isPlainObject(entry)) {
        return
      }

      const sources = isPlainObject(entry._source) ? entry._source : {}
      const strings: Record<string, unknown> = {}

      Object.entries(texts).forEach(([key, text]) => {
        if (isPlainObject(text)) {
          const values = isPlainObject(entry[key]) ? entry[key] : {}
          const items = Object.entries(text).filter(([itemId, label]) => {
            const from = isPlainObject(sources[key]) ? sources[key][itemId] : undefined
            return isTranslated(values[itemId]) && (from === undefined || from === label)
          })

          if (items.length > 0) {
            strings[key] = Object.fromEntries(items.map(([itemId]) => [itemId, values[itemId]]))
          }
        } else if (
          isTranslated(entry[key]) &&
          (sources[key] === undefined || sources[key] === text)
        ) {
          strings[key] = entry[key]
        }
      })

      if (Object.keys(strings).length > 0) {
        published[id] = strings
      }
    })

    if (Object.keys(published).length > 0) {
      result[language] = published
    }
  })

  return result
}

function isTranslated(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.trim().length > 0
  }

  return Array.isArray(value) && value.length > 0
}

// MongoDB can't write a path through a value that isn't an object, such as a translation that
// earlier code cleared to null. These are the values on the strings' paths to turn into empty
// objects first, each with the value read, to write only while it is still there. Two saves at
// once then both write their own strings instead of replacing each other's.
export function getTranslationPathResets(
  language: string,
  existing: Record<string, unknown> | undefined,
  strings: TranslatedString[]
): Array<{ path: string; value: unknown }> {
  const resets = new Map<string, unknown>()

  strings.forEach(({ id, key, itemId }) => {
    const paths = [
      itemId ? [id, key, itemId] : [id, key],
      itemId ? [id, '_source', key, itemId] : [id, '_source', key]
    ]

    paths.forEach(path => {
      let node: unknown = existing

      for (let i = 0; i < path.length - 1; i++) {
        const next = isPlainObject(node) ? node[path[i]] : undefined

        if (next !== undefined && !isPlainObject(next)) {
          resets.set([`translations.${language}`, ...path.slice(0, i + 1)].join('.'), next)
          return
        }

        node = next
      }
    })
  })

  return Array.from(resets, ([path, value]) => ({ path, value }))
}

// The translations with the given resets applied, as they will be once those writes succeed
export function applyTranslationPathResets(
  language: string,
  existing: Record<string, unknown> | undefined,
  resets: Array<{ path: string }>
): Record<string, unknown> {
  const result: Record<string, unknown> = JSON.parse(JSON.stringify(existing ?? {}))
  const prefix = `translations.${language}.`

  resets.forEach(({ path }) => {
    setAt(result, path.slice(prefix.length).split('.'), {})
  })

  return result
}

// What a closed form sends so its closed message can show in another language: each language's
// current closed-message translation, and nothing about its questions
export function getClosedFormTranslations(
  translations: Record<string, unknown> | undefined,
  settings: FormSettings | undefined
): Record<string, Record<string, unknown>> {
  return getPublicTranslations(translations, [], settings)
}

// A language code as the form uses it: lower case, with a hyphen (pt_BR and pt-BR are pt-br)
function normalizeLanguageCode(code: string): string {
  return code.trim().toLowerCase().replace(/_/g, '-')
}

function getSourceLanguage(settings: FormSettings | undefined): string {
  return normalizeLanguageCode(settings?.sourceLanguage || settings?.locale || 'en')
}

export function getTranslationTargetLanguages(settings: FormSettings | undefined): string[] {
  const source = getSourceLanguage(settings)
  return normalizeTranslationLanguages(settings?.languages).filter(language => language !== source)
}

export function getDefaultContentLanguage(settings: FormSettings | undefined): string {
  const language = settings?.defaultLanguage
  return getTranslationTargetLanguages(settings).includes(language)
    ? language
    : getSourceLanguage(settings)
}

export function getLanguageSettingUpdates(
  settings: FormSettings | undefined,
  input: Pick<FormSettings, 'sourceLanguage' | 'locale' | 'languages' | 'defaultLanguage'>
) {
  const updates: {
    'settings.sourceLanguage'?: string
    'settings.defaultLanguage'?: string
    'settings.languages'?: string[]
    $pull?: { 'settings.languages': { $in: string[] } }
  } = {}
  const configurationChanged =
    input.sourceLanguage !== undefined ||
    input.languages !== undefined ||
    input.locale !== undefined
  if (!configurationChanged && input.defaultLanguage === undefined) return updates

  const sourceLanguage = input.sourceLanguage ?? settings?.sourceLanguage
  const source = getSourceLanguage({ sourceLanguage, locale: input.locale || settings?.locale })
  const configured = normalizeTranslationLanguages(settings?.languages)

  if (input.sourceLanguage !== undefined) {
    if (!SUPPORTED_TRANSLATION_LANGUAGES.includes(input.sourceLanguage)) {
      throw new BadRequestException('Unsupported source language')
    }
    if (settings?.sourceLanguage && getTranslationTargetLanguages(settings).includes(source)) {
      throw new BadRequestException('Source language is already a translation target')
    }
    updates['settings.sourceLanguage'] = source
  }

  const languages =
    input.languages === undefined ? configured : normalizeTranslationLanguages(input.languages)
  const targets = languages.filter(language => language !== source)
  if (input.languages !== undefined) {
    updates['settings.languages'] = targets
  } else if (input.sourceLanguage !== undefined && configured.includes(source)) {
    // Confirming a former target keeps saved strings and concurrent additions to the list.
    const duplicates = settings.languages.filter(
      language => typeof language === 'string' && normalizeLanguageCode(language) === source
    )
    updates.$pull = { 'settings.languages': { $in: duplicates } }
  }

  if (input.defaultLanguage !== undefined) {
    const language = input.defaultLanguage ?? source
    if (language !== source && !targets.includes(language)) {
      throw new BadRequestException('Default language must be one of the form languages')
    }
    updates['settings.defaultLanguage'] = language
  } else if (settings?.defaultLanguage && configurationChanged) {
    const previous = settings.defaultLanguage
    // A legacy default can name a translation whose code also matched the old UI locale.
    const next = configured.includes(previous) && targets.includes(previous) ? previous : source
    if (previous !== next) updates['settings.defaultLanguage'] = next
  }
  return updates
}

export function hasFormTranslations(settings: FormSettings | undefined): boolean {
  return getTranslationTargetLanguages(settings).length > 0
}

export function getSubmissionLanguage(
  language: unknown,
  settings: FormSettings | undefined
): string | undefined {
  if (typeof language !== 'string') return

  const languages = getTranslationTargetLanguages(settings)
  if (!languages.length) return

  const code = normalizeLanguageCode(language)
  return code === getSourceLanguage(settings) || languages.includes(code) ? code : undefined
}
