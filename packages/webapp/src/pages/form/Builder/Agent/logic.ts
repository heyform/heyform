import {
  ActionEnum,
  AgentRule,
  CalculateEnum,
  ComparisonEnum,
  FieldKindEnum,
  Logic,
  LogicPayload,
  UNSELECTABLE_FIELD_KINDS,
  Variable
} from '@heyform-inc/shared-types-enums'

import { OTHER_CHOICE_ID, createFieldNavigation } from '@heyform-inc/answer-utils'
import { nanoid } from '@heyform-inc/utils'

import {
  DATE_CONDITIONS,
  DEFAULT_COMPARISONS,
  MULTIPLE_CHOICE_CONDITIONS,
  NUMBER_CONDITIONS,
  SINGLE_CHOICE_CONDITIONS,
  TEXT_CONDITIONS
} from '@/consts'
import { FormFieldType } from '@/types'

import { Draft, allFields, nameOf } from './draft'

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/

// The same comparisons as the rule editor offers: see LogicModal/Condition
function comparisonsOf({ kind }: FormFieldType): string[] {
  const options = (() => {
    switch (kind) {
      case FieldKindEnum.SHORT_TEXT:
      case FieldKindEnum.LONG_TEXT:
      case FieldKindEnum.EMAIL:
      case FieldKindEnum.PHONE_NUMBER:
      case FieldKindEnum.URL:
        return TEXT_CONDITIONS
      case FieldKindEnum.YES_NO:
      case FieldKindEnum.LEGAL_TERMS:
        return SINGLE_CHOICE_CONDITIONS
      case FieldKindEnum.MULTIPLE_CHOICE:
      case FieldKindEnum.PICTURE_CHOICE:
        return MULTIPLE_CHOICE_CONDITIONS
      case FieldKindEnum.DATE:
        return DATE_CONDITIONS
      case FieldKindEnum.NUMBER:
      case FieldKindEnum.RATING:
      case FieldKindEnum.OPINION_SCALE:
        return NUMBER_CONDITIONS
      default:
        return DEFAULT_COMPARISONS
    }
  })()
  return options.map(({ value }) => value)
}

const hasChoices = ({ kind }: FormFieldType) =>
  [FieldKindEnum.YES_NO, FieldKindEnum.MULTIPLE_CHOICE, FieldKindEnum.PICTURE_CHOICE].includes(kind)

function choiceIds({ properties }: FormFieldType): string[] {
  return [
    ...(properties?.choices ?? []).map(({ id }) => id),
    ...(properties?.allowOther ? [OTHER_CHOICE_ID] : [])
  ]
}

function expectedValue(field: FormFieldType, { comparison, value }: AgentRule): unknown {
  const isList = [ComparisonEnum.IS, ComparisonEnum.IS_NOT].includes(comparison)

  if (hasChoices(field)) {
    const ids = [value ?? []].flat().map(String)
    const known = choiceIds(field)
    const missing = ids.find(id => !known.includes(id))
    if (ids.length === 0 || missing !== undefined)
      throw new Error(`Compare with a choice ID of ${nameOf(field)}: ${known.join(', ')}`)
    if (field.properties?.allowMultiple && isList) return ids
    if (ids.length > 1) throw new Error(`Compare ${nameOf(field)} with one choice per rule`)
    return ids[0]
  }

  switch (field.kind) {
    case FieldKindEnum.LEGAL_TERMS:
      if (!['true', 'false'].includes(String(value)))
        throw new Error('Compare legal_terms with true or false')
      return String(value) === 'true'

    case FieldKindEnum.NUMBER:
    case FieldKindEnum.RATING:
    case FieldKindEnum.OPINION_SCALE:
      return toNumber(value)

    case FieldKindEnum.DATE:
      if (!DATE_REGEX.test(String(value))) throw new Error('Compare dates with YYYY-MM-DD')
      return String(value)

    default:
      if (value === undefined || !String(value).trim()) throw new Error('This rule needs a value')
      return String(value)
  }
}

export function toNumber(value: unknown): number {
  const number = typeof value === 'string' && !value.trim() ? NaN : Number(value)
  if (!Number.isFinite(number)) throw new Error(`${JSON.stringify(value)} is not a number`)
  return number
}

function toPayload(
  field: FormFieldType,
  rule: AgentRule,
  isLater: (id: string) => boolean,
  variables: Variable[]
): LogicPayload {
  const { comparison, action, goTo, variableId, operator, amount } = rule
  const comparisons = comparisonsOf(field)
  if (!comparisons.includes(comparison))
    throw new Error(`${nameOf(field)} can only be compared with ${comparisons.join(', ')}`)

  const condition = DEFAULT_COMPARISONS.some(({ value }) => value === comparison)
    ? { comparison }
    : { comparison, expected: expectedValue(field, rule) }

  if (action === ActionEnum.NAVIGATE) {
    if (!goTo || !isLater(goTo))
      throw new Error(`goTo must be the ID of a question or ending after ${nameOf(field)}`)
    return { id: nanoid(12), condition, action: { kind: action, fieldId: goTo } } as LogicPayload
  }

  const variable = variables.find(({ id }) => id === variableId)
  if (!variable) throw new Error(`There is no variable "${variableId}"`)
  if (!operator || amount === undefined) throw new Error('calculate needs an operator and amount')
  if (
    variable.kind === 'string' &&
    ![CalculateEnum.ADDITION, CalculateEnum.ASSIGNMENT].includes(operator)
  )
    throw new Error('A string variable only has addition and assignment')
  const value = variable.kind === 'string' ? String(amount) : toNumber(amount)
  if (operator === CalculateEnum.DIVISION && value === 0) throw new Error("Can't divide by 0")
  return {
    id: nanoid(12),
    condition,
    action: { kind: action, variable: variable.id, operator, value }
  } as LogicPayload
}

export function toPayloads(draft: Draft, field: FormFieldType, rules: AgentRule[]): LogicPayload[] {
  if (rules.length > 0 && UNSELECTABLE_FIELD_KINDS.includes(field.kind))
    throw new Error(`${nameOf(field)} has no answer, so it can't have rules`)
  const navigation = createFieldNavigation(allFields(draft.fields))
  const isLater = (id: string) => navigation.isValidNextFieldId(field.id, id)
  return rules.map(rule => toPayload(field, rule, isLater, draft.variables))
}

// Whether a rule can still work in the form as it is
function isWorking(
  draft: Pick<Draft, 'fields' | 'variables'>,
  fieldId: string,
  { condition, action }: LogicPayload
): boolean {
  const fields = allFields(draft.fields)
  const field = fields.find(({ id }) => id === fieldId)
  if (!field || !comparisonsOf(field).includes(condition.comparison)) return false
  if (hasChoices(field) && 'expected' in condition) {
    const known = choiceIds(field)
    if ([condition.expected].flat().some(id => !known.includes(String(id)))) return false
  }
  return action.kind === ActionEnum.NAVIGATE
    ? createFieldNavigation(fields).isValidNextFieldId(fieldId, action.fieldId)
    : draft.variables.some(({ id }) => id === action.variable)
}

// Takes out the rules that an edit broke, such as ones that lead to a question it deleted. Rules
// that didn't work before are left for the person to look at.
export function dropBrokenRules(
  before: Pick<Draft, 'fields' | 'variables' | 'logics'>,
  after: Draft
): { logics: Logic[]; problems: string[] } {
  const problems: string[] = []
  const fields = allFields(after.fields)
  const logics = after.logics.flatMap(logic => {
    const field = fields.find(({ id }) => id === logic.fieldId)
    if (!field) return []
    const payloads = logic.payloads.filter(
      payload =>
        isWorking(after, logic.fieldId, payload) || !isWorking(before, logic.fieldId, payload)
    )
    const dropped = logic.payloads.length - payloads.length
    if (dropped === 0) return [logic]
    problems.push(`${dropped} rules of ${nameOf(field)} no longer worked and were removed`)
    return payloads.length > 0 ? [{ ...logic, payloads }] : []
  })
  return { logics, problems }
}
