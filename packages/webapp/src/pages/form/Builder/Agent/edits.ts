import { GOOGLE_FONTS } from '@heyform-inc/form-renderer'
import {
  AgentBuilderTools,
  AgentPlace,
  FieldKindEnum,
  FormTheme,
  Logic,
  Variable
} from '@heyform-inc/shared-types-enums'

import {
  ChoiceBranchingErrorCode,
  createFieldNavigation,
  getChoiceBranchingErrors
} from '@heyform-inc/answer-utils'
import { deepEqual, nanoid } from '@heyform-inc/utils'

import { FormFieldType } from '@/types'

import {
  describeHiddenFields,
  describeLogic,
  describeQuestion,
  describeSettings,
  describeVariables
} from './describe'
import { DISPLAY_SETTINGS, Draft, allFields, isEnding, isGroup, isWelcome, nameOf } from './draft'
import type { ImageURL } from './images'
import { dropBrokenRules, toNumber, toPayloads } from './logic'
import { changeQuestion, newQuestion } from './questions'
import { refreshLabels } from './richText'

type Input<K extends keyof AgentBuilderTools> = AgentBuilderTools[K]

interface Edit {
  draft: Draft
  output?: object
  // The question to show, so the person sees what changed
  selectId?: string
  problems?: string[]
}

const MAX_NAME_LENGTH = 100
const HEX_REGEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

function find(draft: Draft, id: string): FormFieldType {
  const field = allFields(draft.fields).find(field => field.id === id)
  if (!field) throw new Error(`There is no question "${id}". Read the form for the current IDs.`)
  // Without its questions, which a group in the flat list doesn't have
  return isGroup(field) ? draft.fields.find(field => field.id === id)! : field
}

const childrenOf = ({ properties }: FormFieldType) => (properties?.fields ?? []) as FormFieldType[]

function withChildren(group: FormFieldType, fields: FormFieldType[]): FormFieldType {
  return { ...group, properties: { ...group.properties, fields } }
}

const groupOf = (fields: FormFieldType[], id: string) =>
  fields.find(field => isGroup(field) && childrenOf(field).some(child => child.id === id))

function replace(fields: FormFieldType[], next: FormFieldType): FormFieldType[] {
  return fields.map(field =>
    field.id === next.id
      ? next
      : isGroup(field)
        ? withChildren(field, replace(childrenOf(field), next))
        : field
  )
}

function remove(fields: FormFieldType[], ids: string[]): FormFieldType[] {
  return fields
    .filter(({ id }) => !ids.includes(id))
    .map(field => (isGroup(field) ? withChildren(field, remove(childrenOf(field), ids)) : field))
}

// The welcome page stays first and endings last, whatever place was asked for.
function insert(
  fields: FormFieldType[],
  added: FormFieldType[],
  place: AgentPlace
): FormFieldType[] {
  const welcome = added.filter(isWelcome)
  const endings = added.filter(isEnding)
  const questions = added.filter(field => !isWelcome(field) && !isEnding(field))
  const anchorId = place.after ?? place.before
  const offset = place.after ? 1 : 0

  if (anchorId && !allFields(fields).some(({ id }) => id === anchorId))
    throw new Error(`There is no question "${anchorId}" to put them next to`)

  const group = anchorId
    ? groupOf(fields, anchorId)
    : fields.find(field => isGroup(field) && field.id === place.groupId)
  if (place.groupId && !anchorId && !group) throw new Error(`There is no group "${place.groupId}"`)

  let result = [...fields]
  if (group && questions.length > 0) {
    if (questions.some(isGroup)) throw new Error("A group can't be put in a group")
    const children = [...childrenOf(group)]
    const index = children.findIndex(({ id }) => id === anchorId)
    children.splice(index < 0 ? children.length : index + offset, 0, ...questions)
    result = replace(result, withChildren(group, children))
  } else {
    const first = result.filter(isWelcome).length
    const last = result.filter(field => !isEnding(field)).length
    const index = anchorId ? result.findIndex(({ id }) => id === anchorId) + offset : last
    result.splice(Math.min(Math.max(index, first), last), 0, ...questions)
  }

  const anchor = result.findIndex(field => field.id === anchorId && isEnding(field))
  result.splice(anchor < 0 ? result.length : anchor + offset, 0, ...endings)
  return [...welcome, ...result]
}

function assertUnique(fields: FormFieldType[]) {
  for (const kind of [FieldKindEnum.WELCOME, FieldKindEnum.PAYMENT])
    if (allFields(fields).filter(field => field.kind === kind).length > 1)
      throw new Error(`A form can only have one ${kind} question`)
}

function branchingProblems({ fields, logics }: Draft): string[] {
  const all = allFields(fields)
  return getChoiceBranchingErrors(all, logics).map(({ fieldId, code, choiceId }) => {
    const field = all.find(({ id }) => id === fieldId)!
    const choice = field.properties?.choices?.find(({ id }) => id === choiceId)
    return code === ChoiceBranchingErrorCode.MISSING_DESTINATION
      ? `${nameOf(field)} sends each answer to its own question, but "${choice?.label ?? 'Other'}" (${choiceId}) has nowhere to go. The form can't be published until it does.`
      : `${nameOf(field)} sends each answer to its own question, so it must be required and allow one answer. The form can't be published until it is.`
  })
}

// Everything that has to hold after the questions changed
function settle(before: Draft, draft: Draft, problems: string[] = []): Draft {
  assertUnique(draft.fields)
  const next = { ...draft, fields: refreshLabels(draft) }

  const fields = allFields(next.fields)
  const navigation = createFieldNavigation(fields)
  for (const { id, nextFieldId } of fields)
    if (nextFieldId && !navigation.isValidNextFieldId(id, nextFieldId))
      problems.push(
        `${nameOf(fields.find(field => field.id === id))} went on to a question that is gone or no longer comes later. It now goes on to the one after it.`
      )

  const { logics, problems: broken } = dropBrokenRules(before, next)
  problems.push(...broken)
  const known = branchingProblems(before)
  problems.push(...branchingProblems({ ...next, logics }).filter(text => !known.includes(text)))
  return { ...next, logics }
}

function addQuestions(draft: Draft, input: Input<'add_questions'>, imageURL: ImageURL): Edit {
  const problems: string[] = []
  const added = input.questions.map(question => newQuestion(question, draft, problems, imageURL))
  const next = settle(draft, { ...draft, fields: insert(draft.fields, added, input) }, problems)
  return {
    draft: next,
    selectId: added[0].id,
    problems,
    output: { added: added.map(({ id }) => describeQuestion(find(next, id))) }
  }
}

function updateQuestions(
  draft: Draft,
  { questions }: Input<'update_questions'>,
  imageURL: ImageURL
): Edit {
  const problems: string[] = []
  const fields = questions.reduce(
    (fields, { id, ...input }) =>
      replace(
        fields,
        changeQuestion(find({ ...draft, fields }, id), input, draft, problems, imageURL)
      ),
    draft.fields
  )
  const next = settle(draft, { ...draft, fields }, problems)
  return {
    draft: next,
    selectId: questions[0].id,
    problems,
    output: { updated: questions.map(({ id }) => describeQuestion(find(next, id))) }
  }
}

function moveQuestions(draft: Draft, { ids, ...place }: Input<'move_questions'>): Edit {
  if (!place.after && !place.before && !place.groupId)
    throw new Error('Say where to: after, before or groupId')
  // A question goes along with its group, and not a second time on its own
  const unique = [...new Set(ids)].filter(
    id => !ids.includes(groupOf(draft.fields, id)?.id as string)
  )
  const moved = unique.map(id => find(draft, id))
  const anchorId = place.after ?? place.before ?? place.groupId
  if (moved.some(field => allFields([field]).some(({ id }) => id === anchorId)))
    throw new Error("Questions can't be moved next to or into themselves")
  const problems: string[] = []
  const fields = insert(remove(draft.fields, unique), moved, place)
  const next = settle(draft, { ...draft, fields }, problems)
  return { draft: next, selectId: unique[0], problems, output: { order: order(next.fields) } }
}

const order = (fields: FormFieldType[]): unknown[] =>
  fields.map(field => (isGroup(field) ? { [field.id]: order(childrenOf(field)) } : field.id))

function deleteQuestions(draft: Draft, { ids }: Input<'delete_questions'>): Edit {
  const deleted = ids.map(id => find(draft, id))
  const all = allFields(draft.fields)
  const next = { ...draft, fields: remove(draft.fields, ids) }
  const left = allFields(next.fields)
  if (!left.some(field => !isWelcome(field) && !isEnding(field) && !isGroup(field)))
    throw new Error('A form needs at least one question. Add the new ones first.')

  const problems: string[] = []
  const settled = settle(draft, next, problems)
  // The nearest one before it that is still there
  const index = all.findIndex(({ id }) => id === deleted[0].id)
  const nearest = [...all.slice(0, index).reverse(), ...left].find(({ id }) =>
    left.some(field => field.id === id)
  )
  return {
    draft: settled,
    selectId: nearest?.id,
    problems,
    output: { deleted: deleted.map(nameOf) }
  }
}

function setLogic(draft: Draft, input: Input<'set_logic'>): Edit {
  const field = find(draft, input.questionId)
  const payloads = toPayloads(draft, field, input.rules)
  let fields = draft.fields

  if (input.next !== undefined) {
    const navigation = createFieldNavigation(allFields(fields))
    if (input.next !== null && !navigation.isValidNextFieldId(field.id, input.next))
      throw new Error(`next must be the ID of a question or ending after ${nameOf(field)}`)
    const { nextFieldId: _, ...rest } = field
    fields = replace(fields, input.next === null ? rest : { ...rest, nextFieldId: input.next })
  }

  const current = draft.logics.find(({ fieldId }) => fieldId === field.id)
  const logic: Logic = { fieldId: field.id, payloads }
  // Still a question that sends each answer to its own place, if the new rules do that as well
  if (current?.branchByAnswer) {
    const branching = { ...logic, branchByAnswer: true }
    if (getChoiceBranchingErrors(allFields(fields), [branching]).length === 0)
      logic.branchByAnswer = true
  }

  const others = draft.logics.filter(({ fieldId }) => fieldId !== field.id)
  const logics =
    payloads.length === 0
      ? others
      : current
        ? draft.logics.map(row => (row === current ? logic : row))
        : [...others, logic]
  return {
    draft: { ...draft, fields, logics },
    selectId: field.id,
    output: { ...describeLogic(logic), next: find({ ...draft, fields }, field.id).nextFieldId }
  }
}

function assertNames(what: string, names: string[]) {
  if (names.some(name => !name || name.length > MAX_NAME_LENGTH))
    throw new Error(`The name of a ${what} must be 1-${MAX_NAME_LENGTH} characters`)
  if (new Set(names).size !== names.length) throw new Error(`Each ${what} needs its own name`)
}

function assertKnown(what: string, list: { id: string }[], ids: (string | undefined)[]) {
  const missing = ids.find(id => id !== undefined && !list.some(item => item.id === id))
  if (missing !== undefined) throw new Error(`There is no ${what} "${missing}"`)
}

function updateVariables(draft: Draft, input: Input<'update_variables'>): Edit {
  const { set = [], delete: deleted = [] } = input
  assertKnown('variable', draft.variables, [...set.map(({ id }) => id), ...deleted])

  const changed = set.map(({ id, name, kind: newKind, value }) => {
    const current = draft.variables.find(variable => variable.id === id)
    const kind = current?.kind ?? newKind
    return {
      ...current,
      id: id ?? nanoid(12),
      name: name.trim(),
      kind,
      value: kind === 'number' ? toNumber(value) : String(value)
    } as Variable
  })
  const variables = [
    ...draft.variables.map(row => changed.find(({ id }) => id === row.id) ?? row),
    ...changed.filter(({ id }) => !draft.variables.some(row => row.id === id))
  ].filter(({ id }) => !deleted.includes(id))
  assertNames(
    'variable',
    variables.map(({ name }) => name)
  )

  const next = { ...draft, variables }
  const { logics, problems } = dropBrokenRules(draft, next)
  return {
    draft: { ...next, logics },
    problems,
    output: { variables: describeVariables(next) }
  }
}

function updateHiddenFields(draft: Draft, input: Input<'update_hidden_fields'>): Edit {
  const { set = [], delete: deleted = [] } = input
  assertKnown('hidden field', draft.hiddenFields, [...set.map(({ id }) => id), ...deleted])

  const changed = set.map(({ id, name }) => ({ id: id ?? nanoid(12), name: name.trim() }))
  const hiddenFields = [
    ...draft.hiddenFields.map(row => changed.find(({ id }) => id === row.id) ?? row),
    ...changed.filter(({ id }) => !draft.hiddenFields.some(row => row.id === id))
  ].filter(({ id }) => !deleted.includes(id))
  assertNames(
    'hidden field',
    hiddenFields.map(({ name }) => name)
  )

  const next = { ...draft, hiddenFields }
  return { draft: next, output: { hiddenFields: describeHiddenFields(next) } }
}

function color(value: string): string {
  if (!HEX_REGEX.test(value)) throw new Error(`"${value}" is not a hex color, such as #1d4ed8`)
  return value
}

function updateTheme(draft: Draft, input: Input<'update_theme'>, imageURL: ImageURL): Edit {
  const { backgroundGradient, backgroundImage, fontFamily, backgroundBrightness, ...colors } = input
  const theme: FormTheme = { ...draft.theme }

  if (fontFamily !== undefined) {
    if (!GOOGLE_FONTS.includes(fontFamily))
      throw new Error(`There is no font "${fontFamily}". Use one of ${GOOGLE_FONTS.join(', ')}`)
    theme.fontFamily = fontFamily
  }
  for (const [key, value] of Object.entries(colors))
    if (value !== undefined) Object.assign(theme, { [key]: color(value) })

  if (backgroundGradient && backgroundImage)
    throw new Error('Give either backgroundGradient or backgroundImage')
  if (backgroundImage) {
    theme.backgroundImage = imageURL(backgroundImage)
    theme.backgroundBrightness = 0
  } else if (backgroundGradient) {
    const { angle, colors } = backgroundGradient
    theme.backgroundImage = `linear-gradient(${angle}deg, ${colors.map(color).join(', ')})`
    theme.backgroundBrightness = 0
  } else if (backgroundGradient === null) {
    theme.backgroundImage = undefined
    theme.backgroundBrightness = 0
  }
  if (backgroundBrightness !== undefined) {
    if (!theme.backgroundImage && backgroundBrightness !== 0)
      throw new Error('backgroundBrightness needs a gradient or image')
    theme.backgroundBrightness = backgroundBrightness
  }

  const { customCSS: _, ...shown } = theme
  return { draft: { ...draft, theme }, output: { theme: shown } }
}

function updateDisplaySettings(
  draft: Draft,
  input: Input<'update_display_settings'>,
  imageURL: ImageURL
): Edit {
  const settings = { ...draft.settings }
  for (const key of DISPLAY_SETTINGS)
    if (input[key] !== undefined) Object.assign(settings, { [key]: input[key] })
  if (input.submitButtonText !== undefined) {
    settings.submitButtonText = input.submitButtonText.trim()
    // The text is only used when it's switched on
    settings.enableSubmitButtonText =
      input.enableSubmitButtonText ?? settings.submitButtonText !== ''
  }
  const { linkPreviewImage } = input
  if (linkPreviewImage !== undefined)
    settings.metaOGImageUrl = linkPreviewImage === null ? '' : imageURL(linkPreviewImage)
  return { draft: { ...draft, settings }, output: { displaySettings: describeSettings(settings) } }
}

export type EditName = Exclude<keyof AgentBuilderTools, 'read_form'>

// The input was checked against the tool's schema on the server
const EDITS: { [K in EditName]: (draft: Draft, input: Input<K>, imageURL: ImageURL) => Edit } = {
  add_questions: addQuestions,
  update_questions: updateQuestions,
  move_questions: moveQuestions,
  delete_questions: deleteQuestions,
  set_logic: setLogic,
  update_variables: updateVariables,
  update_hidden_fields: updateHiddenFields,
  update_theme: updateTheme,
  update_display_settings: updateDisplaySettings
}

export const isEdit = (name: string): name is EditName => name in EDITS

// Does all of an edit or throws, with a message for the model
export function applyEdit(draft: Draft, name: EditName, input: unknown, imageURL: ImageURL): Edit {
  const run = EDITS[name] as (draft: Draft, input: unknown, imageURL: ImageURL) => Edit
  const { problems = [], output, ...edit } = run(draft, input, imageURL)
  return {
    ...edit,
    output: {
      ...(deepEqual(edit.draft, draft) && { note: 'Nothing changed: it was like this already' }),
      ...output,
      ...(problems.length > 0 && { problems })
    }
  }
}
