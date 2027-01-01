import {
  FieldKindEnum,
  FormField,
  Property,
  QUESTION_FIELD_KINDS,
  Validation
} from '@heyform-inc/shared-types-enums'

import { htmlUtils } from './html-utils'
import { helper } from '@heyform-inc/utils'

import { getDateFormat } from './helper'

export interface FieldsToValidateRules
  extends FormField, Validation, Partial<Omit<Property, 'choices' | 'tableColumns'>> {
  title: string
  description: string
  choices?: string[]
}

export function fieldsToValidateRules(fields: FormField[]): FieldsToValidateRules[] {
  let rules: FieldsToValidateRules[] = []

  for (const field of fields) {
    if (!QUESTION_FIELD_KINDS.includes(field.kind)) {
      continue
    }

    if (field.kind === FieldKindEnum.GROUP) {
      rules = [...rules, ...(field.properties?.fields || [])?.map(field => convert(field))]
    } else {
      rules.push(convert(field))
    }
  }

  return rules
}

function convert(field: FormField): FieldsToValidateRules {
  let title = (field.title as string) || ''
  let description = (field.description as string) || ''

  if (helper.isValidArray(field.title)) {
    title = htmlUtils.serialize(field.title as unknown as any, {
      plain: true
    })
  }

  if (helper.isValidArray(field.description)) {
    description = htmlUtils.serialize(field.description as unknown as any, {
      plain: true
    })
  }

  const rule: FieldsToValidateRules = {
    id: field.id,
    kind: field.kind,
    title,
    description,
    validations: field.validations,
    properties: field.properties
  }

  // Validation FieldsToValidateRules
  if (helper.isBool(field.validations?.required)) {
    rule.required = field.validations!.required
  }

  const numericOptions = field.kind === FieldKindEnum.NUMBER ? undefined : { no_symbols: true }

  if (
    helper.isValid(field.validations?.min) &&
    helper.isNumeric(String(field.validations?.min), numericOptions)
  ) {
    rule.min = field.validations!.min
  }

  if (
    helper.isValid(field.validations?.max) &&
    helper.isNumeric(String(field.validations?.max), numericOptions)
  ) {
    rule.max = field.validations!.max
  }

  if (helper.isString(field.validations?.rule)) {
    rule.rule = field.validations!.rule
  }

  if (helper.isString(field.validations?.pattern)) {
    rule.pattern = field.validations!.pattern
  }

  if (helper.isString(field.validations?.errorMessage)) {
    rule.errorMessage = field.validations!.errorMessage
  }

  // Choice
  if (helper.isBool(field.properties?.allowMultiple)) {
    rule.allowMultiple = field.properties!.allowMultiple
  }

  if (helper.isBool(field.properties?.allowOther)) {
    rule.allowOther = field.properties!.allowOther
  }

  if (helper.isBool(field.properties?.allowBlankOther)) {
    rule.allowBlankOther = field.properties!.allowBlankOther
  }

  if (helper.isValidArray(field.properties?.choices)) {
    rule.choices = field.properties!.choices!.map(choice => choice.id)
  }

  // Date format
  if (helper.isString(field.properties?.format)) {
    rule.format = getDateFormat(field.properties!.format!, field.properties?.allowTime)
  }

  // Payment
  if (helper.isNumeric(String(field.properties?.price))) {
    rule.price = field.properties!.price
  }

  // Rating, payment and opinion_scale
  if (
    helper.isValid(field.properties?.total) &&
    helper.isNumeric(String(field.properties?.total), { no_symbols: true })
  ) {
    rule.total = field.properties!.total
  }

  return rule
}
