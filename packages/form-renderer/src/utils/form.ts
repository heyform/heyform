import {
  ChoiceBadgeEnum,
  FORM_FIELD_KINDS,
  FieldKindEnum,
  FormField,
  QUESTION_FIELD_KINDS
} from '@heyform-inc/shared-types-enums'

import {
  applyFieldTranslation,
  escapeHtmlText,
  htmlUtils,
  parsePlainAnswer,
  validateRequiredField
} from '@heyform-inc/answer-utils'
import { helper, type } from '@heyform-inc/utils'

import { CHAR_A_KEY_CODE } from '../consts'
import type { AnyMap, IFormField, IPartialFormField } from '../typings'

export { getNavigateFieldId, sliceFieldsByLogics } from '@heyform-inc/answer-utils'

// Bound each span to its own tag and text before looking for a placeholder attribute.
const PLACEHOLDER_SPAN_REGEX = /<span(\s[^<>]*)>[^<]+<\/span>/gi
const MENTION_ATTRIBUTE_REGEX = /\sdata-mention="([^"]+)"/gi
const HIDDEN_FIELD_ATTRIBUTE_REGEX = /\sdata-hiddenfield="([^"]+)"/gi
const VARIABLE_ATTRIBUTE_REGEX = /\sdata-variable="([^"]+)"/gi

function replacePlaceholderSpans(
  html: string,
  attribute: RegExp,
  replace: (span: string, id: string) => string
) {
  return html.replace(PLACEHOLDER_SPAN_REGEX, (span, attributes: string) => {
    let id: string | undefined

    // Keep the last nonempty ID, as the previous greedy pattern did.
    for (const match of attributes.matchAll(attribute)) {
      id = match[1]
    }

    return id === undefined ? span : replace(span, id)
  })
}

// The fields a respondent can reach, as the renderer lays them out: every question and
// statement with each group followed by its children (a group without any is dropped),
// payment fields only when payments are on, and the top-level endings. initStore() and the
// tests that compare the renderer with the server both build it here.
export function getRespondentFields(
  fields: IFormField[] | undefined,
  translations?: Record<string, any>,
  allowPayment = true
) {
  const list = parseFields(fields, translations)
  const welcomeField = list.find(f => f.kind === FieldKindEnum.WELCOME)
  const thankYouFields = list.filter(f => f.kind === FieldKindEnum.THANK_YOU)
  let allFields = flattenFieldsWithGroups(
    list.filter(f => f.kind !== FieldKindEnum.WELCOME && f.kind !== FieldKindEnum.THANK_YOU),
    translations
  )

  if (!allowPayment) {
    allFields = allFields.filter(f => f.kind !== FieldKindEnum.PAYMENT)
  }

  return { welcomeField, thankYouFields, allFields }
}

// The fields resolveEnding() decides from. Only top-level endings can be shown (Blocks.tsx looks
// the id up in thankYouFields) and the server leaves nested ones out too, so an ending inside a
// group is dropped here instead of becoming the fallback ending ahead of the top-level ones.
export function getEndingRouteFields(allFields: IFormField[], thankYouFields: IFormField[]) {
  return [...allFields.filter(f => f.kind !== FieldKindEnum.THANK_YOU), ...thankYouFields]
}

export function isNotNil(arg: any): boolean {
  return !helper.isNil(arg)
}

// Whether a choice answer includes "Other": typed text, or a blank entry where that's allowed.
export function isOtherAnswered(field: FormField, value?: { other?: string }): boolean {
  if (!field.properties?.allowOther) {
    return false
  }

  return helper.isValid(value?.other) || (!!field.properties.allowBlankOther && value?.other === '')
}

export function isFile(arg: any): boolean {
  return isNotNil(arg) && type(arg) === 'file'
}

export function initialValue(value: any) {
  if (helper.isValid(value)) {
    return value
  }
}

export function replaceHTML(
  html: string,
  values: AnyMap,
  fields: IFormField[],
  query: AnyMap,
  variables: AnyMap
) {
  if (helper.isEmpty(html)) {
    return ''
  }

  // Replace mentions
  html = replacePlaceholderSpans(html, MENTION_ATTRIBUTE_REGEX, (matched, fieldId) => {
    const value = values[fieldId]

    // 0 and false (terms that aren't accepted) are answers too
    if (helper.isEmpty(value)) {
      return matched.replace(/>[^<]+</, '>_____<')
    }

    const field = fields.find(f => f.id === fieldId)

    if (!field) {
      return matched
    }

    const text = parsePlainAnswer(
      {
        ...field,
        value
      } as any,
      true
    )

    // Answers, hidden fields and variables are text: a link to the form sets hidden fields, so
    // none of them can add HTML
    return `<span class="mention" data-mention="${fieldId}">${escapeHtmlText(text)}</span>`
  })

  // Replace hidden fields
  html = replacePlaceholderSpans(html, HIDDEN_FIELD_ATTRIBUTE_REGEX, (matched, varId) => {
    const value = query[varId]

    if (helper.isEmpty(value)) {
      return matched
    }

    return `<span class="hiddenfield" data-hiddenfield="${varId}">${escapeHtmlText(value)}</span>`
  })

  // Replace variables
  html = replacePlaceholderSpans(html, VARIABLE_ATTRIBUTE_REGEX, (matched, varId) => {
    const value = variables[varId]

    if (helper.isEmpty(value)) {
      return matched
    }

    return `<span class="variable" data-variable="${varId}">${escapeHtmlText(value)}</span>`
  })

  return html
}

export function parseFields(
  fields?: IFormField[],
  translations: Record<string, any> = {}
): IFormField[] {
  const result = fields?.filter(f => FORM_FIELD_KINDS.includes(f.kind))

  if (!helper.isValidArray(result)) {
    return []
  }

  return result!.map(raw => {
    // Adapt with old form structure
    const titleSchema = (raw as unknown as any).titleSchema

    // A copy with every text a respondent reads in the requested language where it's
    // translated. The caller's field keeps its own text, so the next render can compare
    // translations with it again.
    const f = {
      ...applyFieldTranslation(
        titleSchema ? { ...raw, title: titleSchema } : raw,
        translations[raw.id]
      )
    }

    const title = f.title as string[]

    if (helper.isArray(title)) {
      f.title = htmlUtils.serialize(title, {
        livePreview: true
      })
    }

    const description = f.description

    if (helper.isArray(description)) {
      f.description = htmlUtils.serialize(description as string[], {
        livePreview: true
      })
    }

    return f
  })
}

export function flattenFieldsWithGroups(
  fields: IFormField[],
  translations?: Record<string, any>
): IFormField[] {
  let result: IFormField[] = []

  fields.forEach(f => {
    if (f.kind === FieldKindEnum.GROUP) {
      const children = parseFields(f.properties?.fields, translations)

      if (helper.isValidArray(children)) {
        if (f.properties?.renderInSinglePage) {
          result.push({
            ...f,
            properties: {
              ...f.properties,
              fields: children
            }
          })
          return
        }

        const row = {
          ...{},
          ...f,
          properties: {
            ...f.properties,
            fields: []
          }
        }

        result = [
          ...result,
          row,
          ...children.map(c => {
            c.parent = row
            return c
          })
        ]
      }
    } else {
      result.push(f)
    }
  })

  return result
}

function getPartialField(field: IFormField): IPartialFormField {
  return {
    id: field.id,
    index: field.index!,
    kind: field.kind,
    title: htmlUtils.plain(field.title as string),
    required: field.validations?.required
  }
}

export function treeFields(fields: IFormField[]): IPartialFormField[] {
  const root = fields.filter(f => helper.isNil(f.parent))
  const children: IFormField[] = fields.filter(f => isNotNil(f.parent))

  return root.map(f => {
    const row = getPartialField(f)

    if (f.kind === FieldKindEnum.GROUP) {
      row.children = f.properties?.renderInSinglePage
        ? (f.properties.fields || []).map(getPartialField)
        : children.filter(c => c.parent?.id === f.id).map(getPartialField)
    }

    return row
  })
}

export function validateLogicField(
  field: IFormField,
  jumpFieldIds: string[],
  values: any
): boolean {
  if (jumpFieldIds.includes(field.id) && !field.isTouched) {
    return validateRequiredField(field, values)
  }

  return true
}

// Answers and skips outlive a branch the respondent backed out of, so count them
// along the current route. Moving past a required question doesn't complete it,
// since submitting sends the respondent back to answer it.
export function calculateProgress(
  fields: IFormField[],
  values: AnyMap,
  passedFieldIds: string[] = []
) {
  // A group only presents its children, so it never holds an answer of its own.
  // When rendered on a single page, count its child questions directly.
  const questions = fields.flatMap<{ field: FormField; parentId?: string }>(f => {
    if (f.kind === FieldKindEnum.GROUP) {
      if (!f.properties?.renderInSinglePage) {
        return []
      }

      return (f.properties.fields || [])
        .filter(c => c.kind !== FieldKindEnum.GROUP && QUESTION_FIELD_KINDS.includes(c.kind))
        .map(c => ({ field: c, parentId: f.id }))
    }

    return QUESTION_FIELD_KINDS.includes(f.kind) ? [{ field: f, parentId: undefined }] : []
  })
  const doneCount = questions.filter(
    ({ field, parentId }) =>
      helper.isValid(values[field.id]) ||
      (!field.validations?.required &&
        (passedFieldIds.includes(field.id) || (!!parentId && passedFieldIds.includes(parentId))))
  ).length

  return {
    questionCount: questions.length,
    percentage: questions.length === 0 ? 0 : Math.round((doneCount / questions.length) * 100)
  }
}

export function numberToChar(number: number, radix = 26): string {
  const arrays: number[] = []

  while (number > radix) {
    arrays.unshift(radix)
    number -= radix
  }

  if (number > 0) {
    arrays.unshift(number)
  }

  return arrays.map(n => String.fromCharCode(CHAR_A_KEY_CODE + n - 1).toLowerCase()).join('')
}

export function questionNumber(number?: number | string, parentNumber?: number | string): string {
  if (number) {
    return parentNumber ? [parentNumber, numberToChar(number! as number)].join('') : String(number)
  }

  return ''
}

export function removeHeading(title?: string) {
  return (title || '').replace(/<h\d>/gi, '<span>').replace(/<\/h\d>/gi, '</span>')
}

export function getChoiceKeyName(badge: ChoiceBadgeEnum, index: number) {
  if (badge === ChoiceBadgeEnum.NUMBER) {
    return String(index + 1)
  }

  if (index >= 26) {
    const prefix = String.fromCharCode(CHAR_A_KEY_CODE + Math.floor((index - 26) / 10))
    const suffix = (index - 26) % 10

    return `${prefix}${suffix}`
  } else {
    return String.fromCharCode(CHAR_A_KEY_CODE + index)
  }
}
