import {
  CHOICES_FIELD_KINDS,
  type Choice,
  FieldKindEnum,
  type FormField,
  type FormSettings
} from '@heyform-inc/shared-types-enums'

import { htmlUtils } from './html-utils'
import { helper } from '@heyform-inc/utils'

import { getChoiceLabelHTML, setChoiceLabelHTML } from './choice-label'
import { flattenFields } from './flatten-fields'
import { getFieldPlaceholder } from './placeholder'

// The translation entry that holds the form's own texts rather than a field's. A field id never
// contains "@".
export const FORM_TRANSLATION_ID = '@form'

export const RICH_TRANSLATION_KEYS = ['title', 'description'] as const
export const TEXT_TRANSLATION_KEYS = [
  'buttonText',
  'leftLabel',
  'centerLabel',
  'rightLabel',
  'placeholder'
] as const
export const VALIDATION_TRANSLATION_KEYS = ['errorMessage'] as const
export const LIST_TRANSLATION_KEYS = [
  'choices',
  'matrixRows',
  'matrixColumns',
  'tableColumns'
] as const
export const CLOSED_FORM_TRANSLATION_KEYS = ['closedFormTitle', 'closedFormDescription'] as const
export const FORM_TRANSLATION_KEYS = [...CLOSED_FORM_TRANSLATION_KEYS, 'submitButtonText'] as const
type FormTranslationKey = (typeof FORM_TRANSLATION_KEYS)[number]

export type RichTranslationKey = (typeof RICH_TRANSLATION_KEYS)[number]
export type TextTranslationKey =
  | (typeof TEXT_TRANSLATION_KEYS)[number]
  | (typeof VALIDATION_TRANSLATION_KEYS)[number]
  | FormTranslationKey
export type ListTranslationKey = (typeof LIST_TRANSLATION_KEYS)[number]

// Every text a respondent reads in one field (or, under FORM_TRANSLATION_ID, in the form), as
// strings: rich text as HTML, and list items such as choices by their id. A choice whose label
// has links is HTML too.
export type TranslationSource = Partial<
  Record<RichTranslationKey | TextTranslationKey, string> &
    Record<ListTranslationKey, Record<string, string>>
>

// One field's stored translation. Rich text is stored parsed, like a field's title. `_source`
// holds the text each value was translated from, so a value whose text has since changed is
// known to be outdated. Translations made before `_source` existed don't have it.
export type FieldTranslation = Partial<
  Record<RichTranslationKey, unknown[] | string | null> &
    Record<TextTranslationKey, string | null> &
    Record<ListTranslationKey, Record<string, string | null> | null>
> & {
  _source?: TranslationSource
}

const LIST_FIELD_KINDS: Record<ListTranslationKey, (field: FormField) => boolean> = {
  // Yes/No choices are matched by their label, so they aren't translated
  choices: field => CHOICES_FIELD_KINDS.includes(field.kind),
  matrixRows: () => true,
  matrixColumns: () => true,
  tableColumns: () => true
}

// The HTML of a list item's label, for a choice that has links in it
function labelToHTML(key: ListTranslationKey, item: unknown): string | undefined {
  return key === 'choices' ? getChoiceLabelHTML((item as Choice | undefined)?.labelHTML) : undefined
}

// Whether a choice's text and its translations are HTML, because its label has links
export function isRichChoice(field: FormField, itemId?: string): boolean {
  const choice = field.properties?.choices?.find(row => row.id === itemId)
  return !!choice && !!labelToHTML('choices', choice)
}

// Rich text as HTML in one form, whether the field holds it parsed (as saved) or as the HTML
// the builder's editor produced, so a translation's source matches on both sides
function richTextToHTML(value: unknown): string | undefined {
  const nodes = typeof value === 'string' ? htmlUtils.parse(value) : value

  if (helper.isArray(nodes)) {
    const html = htmlUtils.serialize(nodes as any[])
    return helper.isValid(html) ? html : undefined
  }

  return undefined
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && helper.isValid(value.trim()) ? value : undefined
}

export function getSubmitButtonText(settings?: FormSettings): string | undefined {
  if (settings?.enableSubmitButtonText === true && typeof settings.submitButtonText === 'string') {
    return settings.submitButtonText.trim() || undefined
  }
}

function getFormText(settings: FormSettings | undefined, key: FormTranslationKey) {
  return key === 'submitButtonText' ? getSubmitButtonText(settings) : text(settings?.[key])
}

export function getFieldTranslationSource(field: FormField): TranslationSource {
  const source: TranslationSource = {}

  RICH_TRANSLATION_KEYS.forEach(key => {
    const html = richTextToHTML(field[key])

    if (html) {
      source[key] = html
    }
  })

  TEXT_TRANSLATION_KEYS.forEach(key => {
    const value = key === 'placeholder' ? getFieldPlaceholder(field) : text(field.properties?.[key])

    if (value) {
      source[key] = value
    }
  })

  if (field.kind === FieldKindEnum.SHORT_TEXT) {
    VALIDATION_TRANSLATION_KEYS.forEach(key => {
      const raw = field.validations?.[key]
      const value = typeof raw === 'string' ? text(raw.trim()) : undefined

      if (value) {
        source[key] = value
      }
    })
  }

  LIST_TRANSLATION_KEYS.forEach(key => {
    const items = field.properties?.[key]

    if (!LIST_FIELD_KINDS[key](field) || !helper.isValidArray(items)) {
      return
    }

    const labels: Record<string, string> = {}

    items!.forEach(item => {
      const label = labelToHTML(key, item) ?? text(item?.label)

      if (item?.id && label) {
        labels[item.id] = label
      }
    })

    if (helper.isValid(labels)) {
      source[key] = labels
    }
  })

  return source
}

// The text of every field a respondent can see, questions inside groups included, keyed by
// field id, plus form-level texts under FORM_TRANSLATION_ID.
export function getFormTranslationSource(
  fields?: FormField[],
  settings?: FormSettings
): Record<string, TranslationSource> {
  const result: Record<string, TranslationSource> = {}

  flattenFields(fields, true).forEach(field => {
    const source = getFieldTranslationSource(field)

    if (helper.isValid(source)) {
      result[field.id] = source
    }
  })

  const formSource: TranslationSource = {}

  FORM_TRANSLATION_KEYS.forEach(key => {
    const value = getFormText(settings, key)

    if (value) {
      formSource[key] = value
    }
  })

  if (helper.isValid(formSource)) {
    result[FORM_TRANSLATION_ID] = formSource
  }

  return result
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// Whether a stored value is still a translation of the current text. A value saved before
// sources were recorded has none, even in an entry where other values do, and can't be checked,
// so it counts as current.
function isCurrent(
  entry: FieldTranslation,
  key: string,
  current: string | undefined,
  itemId?: string
): boolean {
  const sources = isPlainObject(entry._source) ? (entry._source as Record<string, any>) : {}
  const source = itemId
    ? isPlainObject(sources[key])
      ? sources[key][itemId]
      : undefined
    : sources[key]

  return source === undefined || source === current
}

// A copy of the field with every translated text in place: the translation where it was made
// from the field's current text, and the field's own text everywhere else. Questions inside a
// group are translated separately, by their own entry.
export function applyFieldTranslation<T extends FormField>(field: T, entry?: unknown): T {
  if (!isPlainObject(entry)) {
    return field
  }

  const translation = entry as FieldTranslation
  const source = getFieldTranslationSource(field)
  const result: T = { ...field }
  let properties = field.properties

  RICH_TRANSLATION_KEYS.forEach(key => {
    const value = translation[key]

    if (helper.isValid(value) && source[key] && isCurrent(translation, key, source[key])) {
      result[key] = value as any
    }
  })

  TEXT_TRANSLATION_KEYS.forEach(key => {
    const value = text(translation[key])

    if (value && source[key] && isCurrent(translation, key, source[key])) {
      properties = { ...properties, [key]: value }
    }
  })

  if (field.kind === FieldKindEnum.SHORT_TEXT) {
    VALIDATION_TRANSLATION_KEYS.forEach(key => {
      const value = text(translation[key])

      if (value && source[key] && isCurrent(translation, key, source[key])) {
        result.validations = { ...result.validations, [key]: value }
      }
    })
  }

  LIST_TRANSLATION_KEYS.forEach(key => {
    const labels = translation[key]
    const items = field.properties?.[key]

    if (!isPlainObject(labels) || !source[key] || !helper.isValidArray(items)) {
      return
    }

    properties = {
      ...properties,
      [key]: items!.map(item => {
        const label = text(labels[item.id])
        const current = source[key]![item.id]

        if (!label || !current || !isCurrent(translation, key, current, item.id)) {
          return item
        }

        if (!labelToHTML(key, item)) {
          return { ...item, label }
        }

        // HTML with no text, such as a lone <br>, would leave the option blank
        const translated = setChoiceLabelHTML(item as Choice, label)
        return translated.label.trim() ? translated : item
      })
    }
  })

  if (properties !== field.properties) {
    result.properties = properties
  }

  return result
}

// The form-level texts in a language, with the same rule as applyFieldTranslation.
export function applyFormTranslation(
  settings: FormSettings | undefined,
  entry?: unknown
): FormSettings | undefined {
  if (!settings || !isPlainObject(entry)) {
    return settings
  }

  const translation = entry as FieldTranslation
  let result = settings

  FORM_TRANSLATION_KEYS.forEach(key => {
    const value = text(translation[key])
    const current = getFormText(settings, key)

    if (value && current && isCurrent(translation, key, current)) {
      result = { ...result, [key]: value }
    }
  })

  return result
}
