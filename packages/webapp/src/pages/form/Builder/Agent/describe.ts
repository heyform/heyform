import { GOOGLE_FONTS } from '@heyform-inc/form-renderer'
import {
  ActionEnum,
  CHOICES_FIELD_KINDS,
  FieldKindEnum,
  Logic,
  NumberPrice
} from '@heyform-inc/shared-types-enums'

import { OTHER_CHOICE_ID, getFieldPlaceholder } from '@heyform-inc/answer-utils'

import { FormFieldType } from '@/types'

import { type DisplaySettings, Draft, allFields, plainTitle } from './draft'
import { toModelText } from './richText'

// The server cuts longer results off in the middle
const MAX_LENGTH = 50_000
const MAX_OUTLINE_TITLE = 100

// A question the way add_questions and update_questions take it
export function describeQuestion(field: FormFieldType): object {
  const { id, kind, title, description, layout, nextFieldId } = field
  // Whatever a saved question doesn't have is null
  const validations = field.validations ?? {}
  const properties = field.properties ?? {}
  const isChoice = CHOICES_FIELD_KINDS.includes(kind)
  const { price, tableColumns, matrixRows, matrixColumns } = properties
  const items = (list?: { id: string; label: string }[]) =>
    list?.map(({ id, label }) => ({ id, label }))

  const details: Record<string, unknown> = {
    id,
    kind,
    title: toModelText(title),
    description: toModelText(description) || undefined,
    required: validations.required || undefined,
    placeholder: getFieldPlaceholder(field),
    image: layout?.mediaUrl
      ? { layout: layout.align || undefined, brightness: layout.brightness || undefined }
      : undefined,
    choices:
      isChoice || kind === FieldKindEnum.YES_NO
        ? [
            ...(properties.choices ?? []).map(({ id, label, limit, image }) => ({
              id,
              label,
              limit: limit ?? undefined,
              hasImage: (kind === FieldKindEnum.PICTURE_CHOICE && !!image) || undefined
            })),
            ...(properties.allowOther ? [{ id: OTHER_CHOICE_ID, label: 'Other' }] : [])
          ]
        : undefined,
    next: nextFieldId,
    questions: properties.fields?.map(child => describeQuestion(child as FormFieldType))
  }

  if (isChoice) {
    details.allowMultiple = !!properties.allowMultiple
    details.minChoices = (properties.allowMultiple && validations.min) || undefined
    details.maxChoices = (properties.allowMultiple && validations.max) || undefined
    details.randomize = properties.randomize || undefined
    details.verticalAlignment = properties.verticalAlignment || undefined
  }

  switch (kind) {
    case FieldKindEnum.RATING:
    case FieldKindEnum.OPINION_SCALE:
      details.shape = properties.shape
      details.total = properties.total
      details.leftLabel = properties.leftLabel || undefined
      details.centerLabel = properties.centerLabel || undefined
      details.rightLabel = properties.rightLabel || undefined
      break

    case FieldKindEnum.DATE:
    case FieldKindEnum.DATE_RANGE:
      details.dateFormat = properties.format
      details.allowTime = properties.allowTime || undefined
      break

    case FieldKindEnum.PHONE_NUMBER:
      details.defaultCountryCode = properties.defaultCountryCode
      break

    case FieldKindEnum.CHOICE_MATRIX:
      details.rows = items(matrixRows)
      details.columns = items(matrixColumns)
      break

    case FieldKindEnum.INPUT_TABLE:
      details.columns = items(tableColumns)
      break

    case FieldKindEnum.PAYMENT:
      details.currency = properties.currency
      details.price =
        price?.type === 'variable' ? `Variable ${price.ref}` : (price as NumberPrice)?.value
      break

    case FieldKindEnum.THANK_YOU:
      details.redirectUrl = (properties.redirectOnCompletion && properties.redirectUrl) || undefined
      details.redirectDelay = details.redirectUrl ? properties.redirectDelay : undefined
      details.responsesAreNotSaved = properties.discardSubmission || undefined
      break

    default:
      details.buttonText = properties.buttonText || undefined
  }

  return Object.fromEntries(Object.entries(details).filter(([, value]) => value !== null))
}

export function describeLogic({ fieldId, payloads }: Logic): object {
  return {
    questionId: fieldId,
    rules: payloads.map(({ condition, action }) => ({
      comparison: condition.comparison,
      value: 'expected' in condition ? condition.expected : undefined,
      action: action.kind,
      ...(action.kind === ActionEnum.NAVIGATE
        ? { goTo: action.fieldId }
        : { variableId: action.variable, operator: action.operator, amount: action.value })
    }))
  }
}

export const describeVariables = (draft: Pick<Draft, 'variables'>) =>
  draft.variables.map(({ id, name, kind, value }) => ({ id, name, kind, value }))

export const describeHiddenFields = (draft: Pick<Draft, 'hiddenFields'>) =>
  draft.hiddenFields.map(({ id, name }) => ({ id, name }))

export const describeSettings = ({ metaOGImageUrl, ...settings }: DisplaySettings) => ({
  ...settings,
  hasLinkPreviewImage: !!metaOGImageUrl
})

function outline(field: FormFieldType): object {
  return {
    id: field.id,
    kind: field.kind,
    title: plainTitle(field).slice(0, MAX_OUTLINE_TITLE),
    questions: field.properties?.fields?.map(child => outline(child as FormFieldType))
  }
}

export interface FormInfo {
  name?: string
  language?: string
  isPublished?: boolean
  hasUnpublishedChanges?: boolean
  selectedId?: string
  isStripeConnected?: boolean
}

export function describeForm(draft: Draft, info: FormInfo, questionIds?: string[]): object {
  if (questionIds?.length) {
    const fields = allFields(draft.fields)
    const missing = questionIds.filter(id => !fields.some(field => field.id === id))
    return {
      questions: fields.filter(({ id }) => questionIds.includes(id)).map(describeQuestion),
      logic: draft.logics
        .filter(({ fieldId }) => questionIds.includes(fieldId))
        .map(logic => describeLogic(logic)),
      ...(missing.length > 0 && { missing })
    }
  }

  const { backgroundImage, customCSS, ...theme } = draft.theme
  const form = {
    name: info.name,
    language: info.language,
    isPublished: info.isPublished,
    hasUnpublishedChanges: info.hasUnpublishedChanges,
    selectedQuestionId: info.selectedId,
    isStripeConnected: draft.fields.some(({ kind }) => kind === FieldKindEnum.PAYMENT)
      ? !!info.isStripeConnected
      : undefined,
    questions: draft.fields.map(describeQuestion),
    logic: draft.logics.map(describeLogic),
    variables: describeVariables(draft),
    hiddenFields: describeHiddenFields(draft),
    theme: {
      ...theme,
      background: backgroundImage,
      hasCustomCSS: !!customCSS || undefined
    },
    fonts: GOOGLE_FONTS,
    displaySettings: describeSettings(draft.settings)
  }

  return JSON.stringify(form).length <= MAX_LENGTH
    ? form
    : {
        ...form,
        note: 'This form is long, so only the start of each title is here. Read questions by ID for their details and logic.',
        questions: draft.fields.map(outline),
        logic: undefined
      }
}
