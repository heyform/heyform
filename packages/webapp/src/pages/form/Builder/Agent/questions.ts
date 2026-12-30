import { COUNTRIES } from '@heyform-inc/form-renderer'
import {
  AgentNewQuestion,
  AgentQuestionChange,
  AgentQuestionImage,
  AgentQuestionInput,
  CHOICES_FIELD_KINDS,
  Choice,
  Column,
  FieldKindEnum,
  FieldLayoutAlignEnum,
  INPUT_FIELD_KINDS,
  Layout,
  Property,
  QUESTION_FIELD_KINDS,
  RATING_FIELD_KINDS
} from '@heyform-inc/shared-types-enums'

import { getFieldFromKind, getPropertiesFromKind } from '../utils'
import { nanoid } from '@heyform-inc/utils'

import { CURRENCY_OPTIONS, DATE_FORMAT_OPTIONS } from '@/consts'
import { FormFieldType } from '@/types'

import { Draft, isEnding, isGroup, isWelcome, nameOf } from './draft'
import type { ImageURL } from './images'
import { fromModelText } from './richText'

const { RATING, OPINION_SCALE, DATE, DATE_RANGE, PHONE_NUMBER, STATEMENT, GROUP, WELCOME } =
  FieldKindEnum
const { CHOICE_MATRIX, INPUT_TABLE, PAYMENT, PICTURE_CHOICE, THANK_YOU } = FieldKindEnum

const REQUIRED_KINDS = QUESTION_FIELD_KINDS.filter(kind => kind !== GROUP)

// Which kinds have each setting. Models like to fill in a little too much, so what doesn't fit is
// left out and reported instead of failing the whole edit.
const KINDS: Partial<Record<keyof AgentQuestionInput, FieldKindEnum[]>> = {
  required: REQUIRED_KINDS,
  placeholder: INPUT_FIELD_KINDS,
  choices: CHOICES_FIELD_KINDS,
  allowMultiple: CHOICES_FIELD_KINDS,
  minChoices: CHOICES_FIELD_KINDS,
  maxChoices: CHOICES_FIELD_KINDS,
  allowOther: CHOICES_FIELD_KINDS,
  randomize: CHOICES_FIELD_KINDS,
  verticalAlignment: CHOICES_FIELD_KINDS,
  total: RATING_FIELD_KINDS,
  shape: [RATING],
  leftLabel: [OPINION_SCALE],
  centerLabel: [OPINION_SCALE],
  rightLabel: [OPINION_SCALE],
  dateFormat: [DATE, DATE_RANGE],
  allowTime: [DATE, DATE_RANGE],
  defaultCountryCode: [PHONE_NUMBER],
  buttonText: [WELCOME, STATEMENT, GROUP],
  rows: [CHOICE_MATRIX],
  columns: [CHOICE_MATRIX, INPUT_TABLE],
  currency: [PAYMENT],
  price: [PAYMENT],
  redirectUrl: [THANK_YOU],
  redirectDelay: [THANK_YOU]
}

// Matches what the model sent with what is there, so that rules and collected answers keep the IDs
// they refer to. An ID that isn't known is one the model made up for something new.
function mergeItems<T extends Choice | Column>(
  name: string,
  items: NonNullable<AgentQuestionInput['choices']>,
  current: T[] | null | undefined,
  minimum: number,
  imageURL?: ImageURL
): T[] {
  const labels = items.map(({ label }) => label.trim())
  if (items.length < minimum) throw new Error(`${name} needs at least ${minimum}`)
  if (labels.some(label => !label)) throw new Error(`${name} can't have an empty label`)
  const used = new Set<string>()

  return items.map(({ id, limit, image }, index) => {
    const known = current?.find(item => item.id === id && !used.has(item.id))
    const label = labels[index]
    const item = { ...known, id: known?.id ?? nanoid(12), label } as T & Choice
    used.add(item.id)
    // Its links belong to the label it had
    if (known?.label !== label) delete item.labelHTML
    if (limit === null) delete item.limit
    else if (limit !== undefined) item.limit = limit
    if (image === null) delete item.image
    else if (image && imageURL) item.image = imageURL(image)
    return item
  })
}

function oneOf(name: string, value: string, options: { value: string }[]): string {
  if (!options.some(option => option.value === value))
    throw new Error(
      `${name} can't be "${value}". Use one of ${options.map(o => o.value).join(', ')}`
    )
  return value
}

function webPage(value: string): string {
  try {
    const { protocol, href } = new URL(value)
    if (['http:', 'https:'].includes(protocol)) return href
  } catch {
    // Not a URL at all
  }
  throw new Error(`"${value}" is not the address of a web page, such as https://example.com`)
}

function changeKind(field: FormFieldType, kind: FieldKindEnum): FormFieldType {
  if ([field, { kind } as FormFieldType].some(f => isWelcome(f) || isEnding(f) || isGroup(f)))
    throw new Error(`${nameOf(field)} can't become a ${kind}. Add a new question instead.`)
  return { ...field, kind, properties: getPropertiesFromKind(field.properties!, kind) }
}

function changeImage(
  field: FormFieldType,
  image: AgentQuestionImage | null,
  imageURL: ImageURL
): Layout {
  if (image === null) return {}
  const { layout } = field
  const { id, brightness = layout?.brightness ?? 0 } = image
  if (!id && !layout?.mediaUrl) throw new Error(`${nameOf(field)} has no image. Give an image ID.`)
  return {
    ...layout,
    ...(id && { mediaType: 'image', mediaUrl: imageURL(id) }),
    brightness,
    align: image.layout ?? layout?.align ?? FieldLayoutAlignEnum.INLINE
  }
}

export function changeQuestion(
  original: FormFieldType,
  { kind, title, description, image, ...input }: Omit<AgentQuestionChange, 'id'>,
  draft: Draft,
  problems: string[],
  imageURL: ImageURL
): FormFieldType {
  const field = kind && kind !== original.kind ? changeKind(original, kind) : { ...original }
  const validations = { ...field.validations }
  const properties = { ...field.properties } as Property

  if (title !== undefined) field.title = fromModelText(title, draft)
  if (description !== undefined) field.description = fromModelText(description, draft)
  if (image !== undefined) field.layout = changeImage(field, image, imageURL)

  const ignored = (Object.keys(input) as (keyof typeof input)[]).filter(
    key => input[key] !== undefined && KINDS[key] && !KINDS[key]!.includes(field.kind)
  )
  // "Not required" is true for them all the same
  const reported = ignored.filter(key => input[key] !== false && input[key] !== null)
  if (reported.length > 0)
    problems.push(`${nameOf(field)} is a ${field.kind}, which has no ${reported.join(', ')}`)

  for (const key of Object.keys(input) as (keyof typeof input)[]) {
    if (input[key] === undefined || ignored.includes(key)) continue

    switch (key) {
      case 'required':
        validations.required = input.required
        break
      case 'choices':
        if (field.kind !== PICTURE_CHOICE && input.choices!.some(({ image }) => image))
          problems.push(`${nameOf(field)} is a ${field.kind}, which has no images on its choices`)
        properties.choices = mergeItems(
          'choices',
          input.choices!,
          properties.choices,
          1,
          field.kind === PICTURE_CHOICE ? imageURL : undefined
        )
        break
      case 'allowMultiple':
        properties.allowMultiple = input.allowMultiple
        if (!input.allowMultiple) validations.min = validations.max = undefined
        break
      case 'rows':
        properties.matrixRows = mergeItems('rows', input.rows!, properties.matrixRows, 1)
        break
      case 'columns':
        if (field.kind === INPUT_TABLE)
          properties.tableColumns = mergeItems(
            'columns',
            input.columns!,
            properties.tableColumns,
            1
          )
        else
          properties.matrixColumns = mergeItems(
            'columns',
            input.columns!,
            properties.matrixColumns,
            2
          )
        break
      case 'dateFormat':
        properties.format = oneOf(key, input.dateFormat!, DATE_FORMAT_OPTIONS)
        break
      case 'defaultCountryCode':
        properties.defaultCountryCode = oneOf(
          key,
          input.defaultCountryCode!.toUpperCase(),
          COUNTRIES
        )
        break
      case 'currency':
        properties.currency = oneOf(key, input.currency!.toUpperCase(), CURRENCY_OPTIONS)
        break
      case 'price':
        properties.price = { type: 'number', value: input.price! }
        break
      case 'redirectUrl':
        properties.redirectOnCompletion = input.redirectUrl !== null
        if (input.redirectUrl !== null) properties.redirectUrl = webPage(input.redirectUrl!)
        break
      case 'minChoices':
      case 'maxChoices':
        break
      default:
        Object.assign(properties, { [key]: input[key] })
    }
  }

  const { minChoices, maxChoices } = input
  if ((minChoices || maxChoices) && CHOICES_FIELD_KINDS.includes(field.kind)) {
    if (!properties.allowMultiple)
      throw new Error(`${nameOf(field)} needs allowMultiple for minChoices and maxChoices`)
  }
  if (properties.allowMultiple && (minChoices !== undefined || maxChoices !== undefined)) {
    if (minChoices !== undefined) validations.min = minChoices || undefined
    if (maxChoices !== undefined) validations.max = maxChoices || undefined
    const count = (properties.choices?.length ?? 0) + (properties.allowOther ? 1 : 0)
    if ((validations.min ?? 0) > (validations.max || count) || (validations.max ?? 0) > count)
      throw new Error(
        `${nameOf(field)} has ${count} choices, which minChoices and maxChoices must fit`
      )
  }

  return { ...field, validations, properties } as FormFieldType
}

export function newQuestion(
  { kind, questions, ...input }: AgentNewQuestion,
  draft: Draft,
  problems: string[],
  imageURL: ImageURL
): FormFieldType {
  const empty = getFieldFromKind(kind)
  // The example options, rows and columns are there for a person to type over
  if (input.choices) empty.properties!.choices = []
  const field = changeQuestion(empty, input, draft, problems, imageURL)

  if (CHOICES_FIELD_KINDS.includes(kind) && !input.choices)
    throw new Error('A new choice question needs choices')
  if (kind === INPUT_TABLE && !input.columns) throw new Error('A new input_table needs columns')
  if (kind === CHOICE_MATRIX && !(input.rows && input.columns))
    throw new Error('A new choice_matrix needs rows and columns')

  if (kind === GROUP) {
    if (!questions?.length) throw new Error('A new group needs questions')
    field.properties = {
      ...field.properties,
      fields: questions.map(question => {
        if ([GROUP, WELCOME, THANK_YOU].includes(question.kind!))
          throw new Error(`A group can't have a ${question.kind} in it`)
        return newQuestion(question, draft, problems, imageURL)
      })
    }
  }

  return field
}
