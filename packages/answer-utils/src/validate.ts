import {
  AnswerValue,
  FieldKindEnum,
  FormField,
  TextValidationTypeEnum
} from '@heyform-inc/shared-types-enums'
import { RE2JS } from 're2js'
import isAlpha from 'validator/lib/isAlpha'
import isAlphanumeric from 'validator/lib/isAlphanumeric'
import isFQDN from 'validator/lib/isFQDN'
import isIP from 'validator/lib/isIP'
import isNumeric from 'validator/lib/isNumeric'
import isUUID from 'validator/lib/isUUID'

import { helper, type } from '@heyform-inc/utils'

import dayjs from './dayjs'
import { FieldsToValidateRules, fieldsToValidateRules } from './fields-to-validate-rules'
import { isDate, isMobilePhone, parseDate } from './helper'

export interface ValidateErrorResponse {
  id: string
  kind: string
  title?: string
  message: string
  value?: any
}

export class ValidateError extends Error {
  response: ValidateErrorResponse

  constructor(response: ValidateErrorResponse) {
    super()
    this.message = response.message
    this.response = response
  }
}

export function validate(rule: FieldsToValidateRules, value: AnswerValue): void {
  if (!rule.required) {
    if (helper.isNil(value)) {
      return
    }
  } else {
    if (helper.isEmpty(value)) {
      throw new ValidateError({
        id: rule.id,
        kind: rule.kind,
        title: rule.title,
        message: 'This field is required'
      })
    }
  }

  switch (rule.kind) {
    case FieldKindEnum.SHORT_TEXT:
    case FieldKindEnum.LONG_TEXT:
    case FieldKindEnum.COUNTRY:
      validateText(rule, value)
      break

    case FieldKindEnum.NUMBER:
      validateNumber(rule, value)
      break

    case FieldKindEnum.PHONE_NUMBER:
      validatePhoneNumber(rule, value)
      break

    case FieldKindEnum.EMAIL:
      validateEmail(rule, value)
      break

    case FieldKindEnum.URL:
      validateUrl(rule, value)
      break

    case FieldKindEnum.YES_NO:
      validateSingleChoice(rule, value)
      break

    case FieldKindEnum.MULTIPLE_CHOICE:
    case FieldKindEnum.PICTURE_CHOICE:
      validateMultipleChoice(rule, value)
      break

    case FieldKindEnum.RATING:
    case FieldKindEnum.OPINION_SCALE:
      validateRating(rule, value)
      break

    case FieldKindEnum.DATE:
      validateDate(rule, value)
      break

    case FieldKindEnum.DATE_RANGE:
      validateDateRange(rule, value)
      break

    case FieldKindEnum.FILE_UPLOAD:
      validateFile(rule, value)
      break

    case FieldKindEnum.PAYMENT:
      validatePayment(rule, value)
      break

    case FieldKindEnum.FULL_NAME:
      validateFullName(rule, value)
      break

    case FieldKindEnum.ADDRESS:
      validateAddress(rule, value)
      break

    case FieldKindEnum.LEGAL_TERMS:
      validateLegalTerms(rule, value)
      break

    case FieldKindEnum.CHOICE_MATRIX:
      validateChoiceMatrix(rule, value)
      break

    case FieldKindEnum.INPUT_TABLE:
      validateInputTable(rule, value)
      break

    case FieldKindEnum.SIGNATURE:
      validateSignature(rule, value)
      break
  }
}

export function validateFields(fields: FormField[], values: Record<string, AnswerValue>) {
  const rules = fieldsToValidateRules(fields)

  for (const rule of rules) {
    validate(rule, values[rule.id])
  }
}

export function validateRequiredField(field: FormField, values: any): boolean {
  const _field = {
    ...{},
    ...field,
    validations: {
      ...field.validations,
      required: true
    }
  }

  try {
    validateFields([_field], values)
    return true
  } catch (err) {
    return false
  }
}

export const MAX_REGEX_PATTERN_LENGTH = 500
export const MAX_REGEX_ANSWER_LENGTH = 1000
export const MAX_ERROR_MESSAGE_LENGTH = 200

const TEXT_VALIDATION_HANDLERS: Partial<
  Record<TextValidationTypeEnum, { check: (value: string) => boolean; message: string }>
> = {
  [TextValidationTypeEnum.NUMERIC]: {
    check: value => isNumeric(value, { no_symbols: true }),
    message: 'Please enter numbers only'
  },
  [TextValidationTypeEnum.ALPHA]: {
    check: value => isAlpha(value),
    message: 'Please enter letters only (A–Z)'
  },
  [TextValidationTypeEnum.ALPHANUMERIC]: {
    check: value => isAlphanumeric(value),
    message: 'Please enter letters and numbers only (A–Z, 0–9)'
  },
  [TextValidationTypeEnum.IP]: {
    check: value => isIP(value),
    message: 'Please enter a valid IP address'
  },
  [TextValidationTypeEnum.IPV4]: {
    check: value => isIP(value, 4),
    message: 'Please enter a valid IPv4 address'
  },
  [TextValidationTypeEnum.IPV6]: {
    check: value => isIP(value, 6),
    message: 'Please enter a valid IPv6 address'
  },
  [TextValidationTypeEnum.FQDN]: {
    check: value => isFQDN(value),
    message: 'Please enter a valid domain name'
  },
  [TextValidationTypeEnum.UUID]: {
    check: value => isUUID(value),
    message: 'Please enter a valid UUID'
  }
}

export function isValidRegex(pattern: string): boolean {
  if (typeof pattern !== 'string' || !pattern || pattern.length > MAX_REGEX_PATTERN_LENGTH) {
    return false
  }

  try {
    RE2JS.compile(pattern)
    return true
  } catch {
    return false
  }
}

export function validateTextRule(
  value: string,
  rule?: TextValidationTypeEnum,
  pattern?: string
): boolean {
  if (!rule || rule === TextValidationTypeEnum.NONE) {
    return true
  }

  if (rule === TextValidationTypeEnum.REGEX) {
    if (
      typeof pattern !== 'string' ||
      !pattern ||
      pattern.length > MAX_REGEX_PATTERN_LENGTH ||
      value.length > MAX_REGEX_ANSWER_LENGTH
    ) {
      return false
    }

    try {
      return RE2JS.compile(pattern).matcher(value).find()
    } catch {
      return false
    }
  }

  const handler = TEXT_VALIDATION_HANDLERS[rule]
  return handler ? handler.check(value) : false
}

export function getTextRuleErrorMessage(
  rule?: TextValidationTypeEnum,
  customMessage?: string
): string {
  const trimmed = typeof customMessage === 'string' ? customMessage.trim() : ''
  if (trimmed) {
    return trimmed
  }

  if (rule === TextValidationTypeEnum.REGEX) {
    return 'The value does not match the required format'
  }

  if (rule) {
    const handler = TEXT_VALIDATION_HANDLERS[rule]
    if (handler) {
      return handler.message
    }
  }

  return 'The value does not match the required format'
}

function validateText(rule: FieldsToValidateRules, value: AnswerValue) {
  if (!helper.isString(value)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'This field is required'
    })
  }

  if (!validateLength(value, rule.min, rule.max)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: `The text length must be between ${rule.min} to ${rule.max}`
    })
  }

  if (
    rule.kind === FieldKindEnum.SHORT_TEXT &&
    !helper.isEmpty(value) &&
    !validateTextRule(value, rule.rule, rule.pattern)
  ) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: getTextRuleErrorMessage(rule.rule, rule.errorMessage)
    })
  }
}

function validateNumber(rule: FieldsToValidateRules, value: AnswerValue) {
  // A number or numeric text. String(value) would let [3] through and store an array.
  if (!helper.isNumeric(value)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: `This field should be a number`
    })
  }

  if (!validateInt(value, rule.min, rule.max)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: `The number must be between ${rule.min} to ${rule.max}`
    })
  }
}

function validatePhoneNumber(rule: FieldsToValidateRules, value: AnswerValue) {
  if (!isMobilePhone(value)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please enter a valid mobile phone number'
    })
  }
}

function validateEmail(rule: FieldsToValidateRules, value: AnswerValue) {
  if (!helper.isString(value)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'This field is required'
    })
  }

  if (!helper.isEmail(value)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please enter a valid email address'
    })
  }
}

function validateUrl(rule: FieldsToValidateRules, value: AnswerValue) {
  if (!helper.isString(value)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'This field is required'
    })
  }

  if (!helper.isURL(value)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please enter a valid url'
    })
  }
}

function validateSingleChoice(rule: FieldsToValidateRules, value: AnswerValue) {
  if (helper.isEmpty(rule.choices)) {
    return
  }

  if (!rule.choices!.includes(value)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please choose you choice'
    })
  }
}

function validateMultipleChoice(rule: FieldsToValidateRules, value: AnswerValue) {
  if (helper.isEmpty(rule.choices)) {
    return
  }

  if (!helper.isValidArray(value.value)) {
    if (!helper.isObject(value)) {
      value = {}
    }

    value.value = []
  }

  // "Other" is typed text; anything else would be stored and rendered as-is
  if (!helper.isNil(value?.other) && !helper.isString(value.other)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Other value must be text'
    })
  }

  // A blank "Other" is an answer only on questions that allow it.
  const isBlankOther = !!(rule.allowOther && rule.allowBlankOther && value?.other === '')

  if (value.value.length < 1 && helper.isEmpty(value?.other) && !isBlankOther) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'This field is required'
    })
  }

  let isOtherExists = false

  if (!rule.allowOther) {
    if (helper.isValid(value?.other)) {
      throw new ValidateError({
        id: rule.id,
        kind: rule.kind,
        title: rule.title,
        message: 'Other value is not allowed'
      })
    }
  } else {
    isOtherExists = isBlankOther || helper.isValid(value?.other)

    if (!helper.isNil(value?.other) && !isOtherExists) {
      throw new ValidateError({
        id: rule.id,
        kind: rule.kind,
        title: rule.title,
        message: 'Other value should not be empty'
      })
    }
  }

  const count = value.value.length + (isOtherExists ? 1 : 0)

  if (!rule.allowMultiple) {
    if (count > 1) {
      throw new ValidateError({
        id: rule.id,
        kind: rule.kind,
        title: rule.title,
        message: 'Multiple choose is not allowed'
      })
    }

    const result = isOtherExists ? value.value.length === 0 : rule.choices!.includes(value.value[0])

    if (!result) {
      throw new ValidateError({
        id: rule.id,
        kind: rule.kind,
        title: rule.title,
        message: 'Cannot select non-specified choices'
      })
    }
  }

  const result =
    validateInt(count, rule.min, rule.max || undefined) &&
    value.value.filter((row: string) => !rule.choices!.includes(row)).length < 1

  if (!result) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Cannot select non-specified choices'
    })
  }
}

function validateRating(rule: FieldsToValidateRules, value: AnswerValue) {
  // parseInt() alone accepts "3abc", "0x3", "3.9" and [3]
  if (
    !helper.isNumeric(value) ||
    !Number.isInteger(Number(value)) ||
    !validateInt(value, 1, rule.total || undefined)
  ) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Rating value must be number'
    })
  }
}

function validateDate(rule: FieldsToValidateRules, value: AnswerValue) {
  if (!helper.isString(value)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'This field is required'
    })
  }

  if (!isDate(value, rule.format!)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please enter a valid date'
    })
  }
}

function validateDateRange(rule: FieldsToValidateRules, value: AnswerValue) {
  if (!helper.isObject(value)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'This field is required'
    })
  }

  // rule.format already includes the time token when the field allows it.
  const start = parseDate(value.start, rule.format!)
  const end = parseDate(value.end, rule.format!)

  if (!start) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: "Start date isn't valid"
    })
  }

  if (!end) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: "End date isn't valid"
    })
  }

  // Unpadded dates such as `2026-4-5` are valid but fail a strict parse. A strict parse is still
  // the one to compare when it works, because it reads every token, such as seconds.
  const strictStart = dayjs(value.start, rule.format!, true)
  const strictEnd = dayjs(value.end, rule.format!, true)
  const isReversed =
    strictStart.isValid() && strictEnd.isValid() ? strictEnd.isBefore(strictStart) : end < start

  if (isReversed) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'End date must be after start date'
    })
  }
}

function validateFile(rule: FieldsToValidateRules, value: AnswerValue) {
  // A chosen file is validated before upload; JSON can't be a File, so the server still needs a URL.
  if (type(value) === 'file') {
    return
  }

  let url: unknown = value

  if (helper.isObject(value)) {
    url = value.url

    if (typeof url !== 'string') {
      const prefix = value.urlPrefix ?? value.cdnUrlPrefix
      const key = value.key ?? value.cdnKey

      if (typeof prefix === 'string' && typeof key === 'string' && key.length > 0) {
        url = `${prefix.replace(/\/$/, '')}/${key.replace(/^\//, '')}`
      }
    }
  }

  let valid = false

  if (typeof url === 'string') {
    try {
      valid = ['http:', 'https:'].includes(new URL(url).protocol)
    } catch {}
  }

  if (!valid) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please upload a valid file'
    })
  }
}

// Every part of a compound answer is typed text (or left out)
function validateTextParts(rule: FieldsToValidateRules, value: AnswerValue, keys: string[]) {
  if (
    !helper.isObject(value) ||
    keys.some(key => !helper.isNil(value[key]) && !helper.isString(value[key]))
  ) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'This field must contain text'
    })
  }
}

function validateFullName(rule: FieldsToValidateRules, value: AnswerValue) {
  validateTextParts(rule, value, ['firstName', 'lastName'])

  if (helper.isEmpty(value.firstName)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please enter first name'
    })
  }

  if (helper.isEmpty(value.lastName)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please enter last name'
    })
  }
}

function validateAddress(rule: FieldsToValidateRules, value: AnswerValue) {
  validateTextParts(rule, value, ['address1', 'address2', 'city', 'state', 'zip', 'country'])

  if (helper.isEmpty(value.address1)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please enter address1'
    })
  }

  if (helper.isEmpty(value.city)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please enter city'
    })
  }

  if (helper.isEmpty(value.state)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please enter state'
    })
  }

  if (helper.isEmpty(value.zip)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please enter zip'
    })
  }

  if (helper.isEmpty(value.country)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Please select country'
    })
  }
}

function validatePayment(rule: FieldsToValidateRules, value: AnswerValue) {
  if (helper.isValid(process.env.VALIDATE_CLIENT_SIDE)) {
    if (!helper.isValid(value.name)) {
      throw new ValidateError({
        id: rule.id,
        kind: rule.kind,
        title: rule.title,
        message: 'Name on card is incomplete'
      })
    }

    if (!helper.isTrue(value.cardNumber)) {
      throw new ValidateError({
        id: rule.id,
        kind: rule.kind,
        title: rule.title,
        message: 'Card number is incomplete'
      })
    }

    if (!helper.isTrue(value.cardExpiry)) {
      throw new ValidateError({
        id: rule.id,
        kind: rule.kind,
        title: rule.title,
        message: 'Expiry date is incomplete'
      })
    }

    if (!helper.isTrue(value.cardCvc)) {
      throw new ValidateError({
        id: rule.id,
        kind: rule.kind,
        title: rule.title,
        message: 'Card cvc is incomplete'
      })
    }

    return
  }

  if (helper.isEmpty(value.amount) || value.amount < 0) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Invalid payment amount'
    })
  }

  if (helper.isEmpty(value.currency)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'Invalid payment currency'
    })
  }
}

function validateInt(value: any, min?: number, max?: number): boolean {
  const number = Number(value)
  return (
    !Number.isNaN(number) &&
    (helper.isNil(max) || number <= max!) &&
    (helper.isNil(min) || number >= min!)
  )
}

function validateLength(value: AnswerValue, min?: number, max?: number): boolean {
  return (max ? value.length <= max : true) && value.length >= (min || 0)
}

function validateLegalTerms(rule: FieldsToValidateRules, value: AnswerValue): void {
  if (typeof value !== 'boolean' || (rule.required && value !== true)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'This field must be accepted'
    })
  }
}

function isTableCell(cell: unknown): boolean {
  return (
    helper.isNil(cell) || helper.isString(cell) || helper.isNumber(cell) || helper.isBoolean(cell)
  )
}

function validateChoiceMatrix(rule: FieldsToValidateRules, value: AnswerValue): void {
  const rows = new Set(rule.properties?.matrixRows?.map(row => row.id))
  const columns = new Set(rule.properties?.matrixColumns?.map(column => column.id))
  const selectedRows = new Set<string>()
  const valid =
    Array.isArray(value) &&
    value.every(selection => {
      if (
        !helper.isPlainObject(selection) ||
        !rows.has(selection.rowId) ||
        !columns.has(selection.columnId) ||
        selectedRows.has(selection.rowId) ||
        Object.keys(selection).length !== 2
      ) {
        return false
      }

      selectedRows.add(selection.rowId)
      return true
    })

  if (!valid || (rule.required && selectedRows.size !== rows.size)) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: valid ? 'This field is required' : 'This field must contain valid matrix selections'
    })
  }
}

function validateInputTable(rule: FieldsToValidateRules, value: AnswerValue): void {
  if (
    !helper.isArray(value) ||
    !value.every(
      row => helper.isPlainObject(row) && Object.values(row).every(cell => isTableCell(cell))
    )
  ) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'This field must contain valid table rows'
    })
  }
}

function validateSignature(rule: FieldsToValidateRules, value: AnswerValue): void {
  let valid = helper.isString(value) && value.startsWith('data:image/png;base64,')

  if (!valid && helper.isString(value)) {
    try {
      const url = new URL(value)
      valid = url.protocol === 'http:' || url.protocol === 'https:'
    } catch {
      valid = false
    }
  }

  if (!valid) {
    throw new ValidateError({
      id: rule.id,
      kind: rule.kind,
      title: rule.title,
      message: 'This field must contain a valid signature'
    })
  }
}
