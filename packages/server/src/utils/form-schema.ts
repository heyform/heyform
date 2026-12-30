import {
  CHOICES_FIELD_KINDS,
  Choice,
  FieldKindEnum,
  FormField,
  INPUT_FIELD_KINDS,
  Logic,
  TextValidationTypeEnum
} from '@heyform-inc/shared-types-enums'
import { BadRequestException, HttpStatus } from '@nestjs/common'

import { APP_HOMEPAGE_URL } from '@environments'
import {
  MAX_ERROR_MESSAGE_LENGTH,
  MAX_PLACEHOLDER_LENGTH,
  MAX_REGEX_PATTERN_LENGTH,
  createFieldNavigation,
  flattenFields,
  getChoiceBranchingErrors,
  getChoiceLabelHTML,
  htmlUtils,
  isValidRegex,
  setChoiceLabelHTML
} from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

const ALLOWED_BLOCK_TAGS = ['div', 'h1', 'h2', 'h3', 'p', 'br']
const ALLOWED_TAGS = [
  'text',
  'span',
  'bold',
  'strong',
  'code',
  'a',
  'b',
  'i',
  'u',
  's',
  'mention',
  'variable',
  'hiddenfield',
  ...ALLOWED_BLOCK_TAGS
]
const ALLOWED_ATTRIBUTES = [
  'href',
  'class',
  'data-mention',
  'data-variable',
  'data-hiddenfield',
  'contenteditable',
  'id'
]
const EMBED_URL_MAX_LENGTH = 2048
const EMBED_HTML_MAX_LENGTH = 100_000
const EMBED_MIN_HEIGHT = 100
const EMBED_MAX_HEIGHT = 2000
// Links may only lead to web pages, email addresses and phone numbers: any other scheme, such
// as javascript:, file: or one that opens an app, is dropped
const SAFE_URL_PROTOCOLS = new Set(['http', 'https', 'mailto', 'tel'])
const URL_PROTOCOL_CONTROL_CHARS_REGEX = /[\u0000-\u001f\u007f\s]+/g
const UNSAFE_CUSTOM_CSS_REGEX = /[<>\u0000]/
const UNSAFE_CSS_VALUE_REGEX = /[<>{};]/

function isUnsafeUrlProtocol(value: unknown): boolean {
  const matched = String(value || '')
    .trimStart()
    // A colon after a slash or question mark is in the path or query, not a scheme
    .match(/^([^:/?]+):/)

  if (!matched) {
    return false
  }

  const protocol = matched[1].replace(URL_PROTOCOL_CONTROL_CHARS_REGEX, '').toLowerCase()
  return !SAFE_URL_PROTOCOLS.has(protocol)
}

function escapeText(value: unknown): string {
  return String(value).replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeAttribute(value: unknown): string {
  // Drafts pass through this sanitizer again on save and publish.
  return String(value)
    .replace(/&(?!(?:amp|quot|lt|gt);)/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function sanitizeAttributes(attributes: Record<string, any> = {}): Record<string, string> {
  const result: Record<string, string> = {}

  for (const key of Object.keys(attributes)) {
    if (!ALLOWED_ATTRIBUTES.includes(key)) {
      continue
    }

    const value = String(attributes[key] || '')

    if (key === 'href' && isUnsafeUrlProtocol(value)) {
      continue
    }

    result[key] = escapeAttribute(value)
  }

  return result
}

function sanitizeRichTextNode(node: unknown): any[] | string | undefined {
  if (typeof node === 'string') {
    return escapeText(node)
  }

  if (!Array.isArray(node)) {
    return
  }

  const [tag, second, third] = node

  if (!ALLOWED_TAGS.includes(tag)) {
    return
  }

  // htmlUtils.parse omits the body array for empty tags with attributes, e.g. ['variable', { id }]
  const hasBody = Array.isArray(second)
  const body = hasBody ? second : undefined
  const attributes = hasBody ? third : second && typeof second === 'object' ? second : undefined

  const sanitizedBody = Array.isArray(body) ? body.map(sanitizeRichTextNode).filter(Boolean) : []
  const sanitizedAttributes = sanitizeAttributes(attributes)
  const sanitizedNode: any[] = [tag]

  if (sanitizedBody.length > 0) {
    sanitizedNode.push(sanitizedBody)
  }

  if (Object.keys(sanitizedAttributes).length > 0) {
    if (sanitizedBody.length < 1) {
      sanitizedNode.push([])
    }

    sanitizedNode.push(sanitizedAttributes)
  }

  return sanitizedNode
}

function sanitizeRichTextNodes(nodes: unknown[]): any[] {
  return nodes.map(sanitizeRichTextNode).filter(Boolean)
}

export function sanitizeRichTextSchema(value: unknown): any[] {
  if (Array.isArray(value)) {
    return sanitizeRichTextNodes(value)
  }

  if (typeof value === 'string') {
    return sanitizeRichTextNodes(htmlUtils.parse(value))
  }

  return []
}

function isAppUrl(url: string): boolean {
  try {
    const { hostname } = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url)
    return hostname === new URL(APP_HOMEPAGE_URL).hostname
  } catch {
    return false
  }
}

// The renderer shows ending widgets in a sandboxed frame and checks these values again. Saved
// values stay within what it shows, whichever API wrote them.
function sanitizeEmbedProperties(properties: Record<string, any>): Record<string, any> {
  const sanitized = { ...properties }

  for (const key of ['enableEmbedUrl', 'enableEmbedHtml']) {
    if (key in sanitized) {
      sanitized[key] = sanitized[key] === true
    }
  }

  if (sanitized.embedUrl != null) {
    const url = typeof sanitized.embedUrl === 'string' ? sanitized.embedUrl.trim() : ''

    // A URL on HeyForm itself would show HeyForm's pages, signed in, inside the form
    if (!url || url.length > EMBED_URL_MAX_LENGTH || isUnsafeUrlProtocol(url) || isAppUrl(url)) {
      delete sanitized.embedUrl
    } else {
      sanitized.embedUrl = url
    }
  }

  if (sanitized.embedHtml != null) {
    if (typeof sanitized.embedHtml !== 'string') {
      delete sanitized.embedHtml
    } else if (sanitized.embedHtml.length > EMBED_HTML_MAX_LENGTH) {
      throw new BadRequestException(
        `Embedded HTML must be at most ${EMBED_HTML_MAX_LENGTH} characters`
      )
    }
  }

  for (const key of ['embedUrlHeight', 'embedHtmlHeight']) {
    if (sanitized[key] == null) {
      continue
    }

    const height = Number(sanitized[key])

    if (!Number.isFinite(height) || height <= 0) {
      delete sanitized[key]
    } else {
      sanitized[key] = Math.min(Math.max(Math.ceil(height), EMBED_MIN_HEIGHT), EMBED_MAX_HEIGHT)
    }
  }

  return sanitized
}

// Keeps an option's plain label in step with the one that has links. Only multiple and picture
// choice show links: others, such as Yes/No, match their options by label.
function sanitizeChoice(choice: Choice, canLink: boolean): Choice {
  if (!choice || !Object.prototype.hasOwnProperty.call(choice, 'labelHTML')) {
    return choice
  }

  if (canLink && getChoiceLabelHTML(choice.labelHTML)) {
    return setChoiceLabelHTML(choice, choice.labelHTML!)
  }

  const { labelHTML: _, ...rest } = choice
  return rest
}

const VALID_TEXT_RULES = new Set<string>(Object.values(TextValidationTypeEnum))

function sanitizeValidations(kind: unknown, validations: unknown): Record<string, any> | undefined {
  if (!validations || typeof validations !== 'object' || Array.isArray(validations)) {
    return validations as any
  }

  const next = { ...(validations as Record<string, any>) }

  if (kind !== FieldKindEnum.SHORT_TEXT) {
    delete next.rule
    delete next.pattern
    delete next.errorMessage
    return next
  }

  if (next.rule !== undefined) {
    if (typeof next.rule !== 'string' || !VALID_TEXT_RULES.has(next.rule)) {
      throw new BadRequestException('Invalid short text validation rule')
    }

    if (next.rule === TextValidationTypeEnum.NONE) {
      delete next.rule
      delete next.pattern
      delete next.errorMessage
      return next
    }
  } else {
    delete next.pattern
    delete next.errorMessage
    return next
  }

  if (next.pattern !== undefined) {
    if (typeof next.pattern !== 'string' || next.pattern.length > MAX_REGEX_PATTERN_LENGTH) {
      throw new BadRequestException(
        `Regex pattern must be at most ${MAX_REGEX_PATTERN_LENGTH} characters`
      )
    }

    if (next.rule !== TextValidationTypeEnum.REGEX || !next.pattern) {
      delete next.pattern
    }
  }

  if (next.errorMessage !== undefined) {
    if (typeof next.errorMessage !== 'string') {
      throw new BadRequestException('Custom error message must be a string')
    }

    const trimmed = next.errorMessage.trim()
    if (trimmed.length > MAX_ERROR_MESSAGE_LENGTH) {
      throw new BadRequestException(
        `Custom error message must be at most ${MAX_ERROR_MESSAGE_LENGTH} characters`
      )
    }

    if (trimmed) {
      next.errorMessage = trimmed
    } else {
      delete next.errorMessage
    }
  }

  return next
}

function sanitizePlaceholder(kind: FieldKindEnum, properties: Record<string, any>) {
  const { placeholder, ...rest } = properties

  if (!INPUT_FIELD_KINDS.includes(kind) || helper.isNil(placeholder)) {
    return rest
  }

  if (typeof placeholder !== 'string') {
    throw new BadRequestException('Placeholder must be a string')
  }

  const trimmed = placeholder.trim()

  if (trimmed.length > MAX_PLACEHOLDER_LENGTH) {
    throw new BadRequestException(
      `Placeholder must be at most ${MAX_PLACEHOLDER_LENGTH} characters`
    )
  }

  return trimmed ? { ...rest, placeholder: trimmed } : rest
}

function sanitizeField(field: Record<string, any>): Record<string, any> {
  const sanitized = {
    ...field
  }

  for (const key of ['title', 'titleSchema', 'description']) {
    if (Object.prototype.hasOwnProperty.call(sanitized, key)) {
      sanitized[key] = sanitizeRichTextSchema(sanitized[key])
    }
  }

  if (sanitized.kind === FieldKindEnum.THANK_YOU && sanitized.properties) {
    sanitized.properties = sanitizeEmbedProperties(sanitized.properties)
  }

  if (Object.prototype.hasOwnProperty.call(sanitized, 'validations')) {
    sanitized.validations = sanitizeValidations(sanitized.kind, sanitized.validations)
  }

  if (Object.prototype.hasOwnProperty.call(sanitized.properties ?? {}, 'placeholder')) {
    sanitized.properties = sanitizePlaceholder(sanitized.kind, sanitized.properties)
  }

  if (Array.isArray(sanitized.properties?.choices)) {
    sanitized.properties = {
      ...sanitized.properties,
      choices: sanitized.properties.choices.map((choice: Choice) =>
        sanitizeChoice(choice, CHOICES_FIELD_KINDS.includes(sanitized.kind))
      )
    }
  }

  if (Array.isArray(sanitized.properties?.fields)) {
    sanitized.properties = {
      ...sanitized.properties,
      fields: sanitized.properties.fields.map(sanitizeField)
    }
  }

  return sanitized
}

export function assertValidDraftVersion(matches: boolean): void {
  if (!matches) {
    throw new BadRequestException({
      statusCode: HttpStatus.BAD_REQUEST,
      error: 'invalid_draft_version',
      message: 'The version provided is not valid'
    })
  }
}

export function sanitizeFormDrafts(drafts: any[]): any[] {
  return drafts.map(sanitizeField)
}

export function assertValidShortTextValidations(drafts: FormField[]): void {
  for (const field of flattenFields(drafts, true)) {
    if (
      field.kind === FieldKindEnum.SHORT_TEXT &&
      field.validations?.rule === TextValidationTypeEnum.REGEX &&
      (!field.validations.pattern || !isValidRegex(field.validations.pattern))
    ) {
      throw new BadRequestException('Short text regex validation requires a valid pattern')
    }
  }
}

function hasNextFieldIds(fields: FormField[] = []): boolean {
  return fields.some(
    field => field.nextFieldId != null || hasNextFieldIds(field.properties?.fields)
  )
}

export function assertValidFormNavigation(drafts: FormField[]): void {
  // Forms without explicit destinations navigate in form order as before, so
  // leave their existing structure alone.
  if (!hasNextFieldIds(drafts)) {
    return
  }

  // The renderer supports one group level. Reject unsupported nesting instead
  // of accepting destinations that neither renderer nor submission can traverse.
  for (const field of drafts) {
    if (field.properties?.fields?.some(child => child.kind === FieldKindEnum.GROUP)) {
      throw new BadRequestException('Nested question groups are not supported')
    }
  }
  const fields = flattenFields(drafts, true)
  const navigation = createFieldNavigation(fields)
  const ids = new Set<string>()

  for (const field of fields) {
    if (ids.has(field.id)) {
      throw new BadRequestException('Field IDs must be unique')
    }
    ids.add(field.id)
    if (
      field.nextFieldId != null &&
      (typeof field.nextFieldId !== 'string' ||
        !navigation.isValidNextFieldId(field.id, field.nextFieldId))
    ) {
      throw new BadRequestException(
        'The next question must be a later question or ending in this form'
      )
    }
  }
}

// Draft labels can be empty while the author is editing them.
export function assertValidChoiceMatrices(drafts: FormField[], publishing = false): void {
  function validAxis(axis: unknown, minimum: number): boolean {
    if (!Array.isArray(axis) || axis.length < minimum) return false

    const ids = new Set<string>()
    for (const item of axis) {
      if (
        typeof item?.id !== 'string' ||
        !item.id.trim() ||
        ids.has(item.id) ||
        typeof item.label !== 'string' ||
        (publishing && !item.label.trim())
      )
        return false

      ids.add(item.id)
    }

    return true
  }

  for (const field of flattenFields(drafts, true)) {
    if (
      field.kind === FieldKindEnum.CHOICE_MATRIX &&
      (!validAxis(field.properties?.matrixRows, 1) ||
        !validAxis(field.properties?.matrixColumns, 2))
    ) {
      throw new BadRequestException(
        'A choice matrix needs at least one row and two columns with valid labels'
      )
    }
  }
}

// Drafts may be mid-edit, so this runs when publishing.
export function assertValidChoiceBranching(drafts: FormField[], logics?: Logic[]): void {
  const fields = flattenFields(drafts, true)
  const [error] = getChoiceBranchingErrors(fields, logics)

  if (error) {
    const field = fields.find(f => f.id === error.fieldId)
    // Sanitized drafts store titles as rich-text schemas rather than HTML.
    const html = Array.isArray(field?.title)
      ? htmlUtils.serialize(field!.title)
      : String(field?.title || '')
    const title = htmlUtils.plain(html).trim() || error.fieldId

    throw new BadRequestException({
      statusCode: HttpStatus.BAD_REQUEST,
      error: 'invalid_choice_branching',
      message: `"${title}" branches by answer, so it must be required, single-select, and every answer needs a destination`,
      fieldId: error.fieldId,
      code: error.code
    })
  }
}

export function isSafeCustomCSS(value?: string): boolean {
  if (value === undefined || value === null || value === '') {
    return true
  }

  return !UNSAFE_CUSTOM_CSS_REGEX.test(value)
}

export function isSafeCSSValue(value?: string): boolean {
  if (value === undefined || value === null || value === '') {
    return true
  }

  return !UNSAFE_CSS_VALUE_REGEX.test(value) && !value.includes('\u0000')
}
