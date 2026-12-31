import { FieldKindEnum } from '@heyform-inc/shared-types-enums'

import { deepEqual } from '@heyform-inc/utils'

import { FormFieldType } from '@/types'

import { Draft, allFields, isEnding, isGroup, isWelcome } from './draft'
import { dropBrokenRules } from './logic'
import { refreshLabels } from './richText'

// One edit of the agent
export interface Step {
  before: Draft
  after: Draft
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

// Takes `current` back from what the agent made of it (`from`) to what it was (`to`). Whatever the
// person changed since stays the way they made it.
function mergeValue(from: unknown, to: unknown, current: unknown): unknown {
  if (deepEqual(from, current)) return to
  if (!isObject(from) || !isObject(to) || !isObject(current)) return current
  return Object.fromEntries(
    [...new Set([...Object.keys(current), ...Object.keys(to)])]
      .map(key => [key, mergeValue(from[key], to[key], current[key])])
      .filter(([, value]) => value !== undefined)
  )
}

interface MergedList<T> {
  items: T[]
  // Those of `to` and `current` in one order
  ids: string[]
}

// The same for a list, where items are told apart by their ID
function mergeList<T>(
  from: T[],
  to: T[],
  current: T[],
  idOf: (item: T) => string,
  mergeItem: (from: T, to: T, current: T) => T
): MergedList<T> {
  const byId = (list: T[]) => new Map(list.map(item => [idOf(item), item]))
  const [before, target, now] = [byId(from), byId(to), byId(current)]
  const kept = new Map<string, T>()

  for (const [id, item] of now) {
    const [a, b] = [before.get(id), target.get(id)]
    // Added by the edit, and nobody has worked on it since
    if (a && !b && deepEqual(a, item)) continue
    kept.set(id, a && b ? mergeItem(a, b, item) : item)
  }
  // Removed by the edit
  for (const [id, item] of target) if (!before.has(id) && !now.has(id)) kept.set(id, item)

  // The old order, unless the person has moved things since
  const shared = (list: Map<string, T>) =>
    [...list.keys()].filter(id => before.has(id) && now.has(id))
  const isMoved = !deepEqual(shared(before), shared(now))
  const [first, second] = isMoved ? [now, target] : [target, now]
  const ids = [...first.keys()].filter(id => kept.has(id))
  const others = [...second.keys()]
  others.forEach((id, index) => {
    if (!kept.has(id) || ids.includes(id)) return
    const previous = others
      .slice(0, index)
      .reverse()
      .find(other => ids.includes(other))
    ids.splice(previous ? ids.indexOf(previous) + 1 : 0, 0, id)
  })
  return { ids, items: ids.map(id => kept.get(id)!) }
}

// A question on its own, with the group it is in. That way a question that moved in or out of a
// group is still the same one.
interface Row {
  id: string
  groupId?: string
  field: FormFieldType
}

function toRows(fields: FormFieldType[], groupId?: string): Row[] {
  return fields.flatMap<Row>(({ index: _, isCollapsed: __, parent: ___, ...field }) => {
    if (!isGroup(field)) return [{ id: field.id, groupId, field }]
    const { fields: children, ...properties } = field.properties ?? {}
    return [
      { id: field.id, groupId, field: { ...field, properties } },
      ...toRows((children ?? []) as FormFieldType[], field.id)
    ]
  })
}

function toFields(rows: Row[], collapsed: Set<string>): FormFieldType[] {
  const groups = new Set(rows.filter(({ field }) => isGroup(field)).map(({ id }) => id))
  const top = rows
    .filter(({ groupId }) => !groupId || !groups.has(groupId))
    .map(({ id, field }) =>
      isGroup(field)
        ? {
            ...field,
            isCollapsed: collapsed.has(id),
            properties: {
              ...field.properties,
              fields: rows.filter(row => row.groupId === id).map(row => row.field)
            }
          }
        : field
    )
  const questions = top.filter(field => !isWelcome(field) && !isEnding(field))
  return [...top.filter(isWelcome), ...questions, ...top.filter(isEnding)]
}

function mergeRow(from: Row, to: Row, current: Row): Row {
  // The settings of one kind mean nothing to another, so a changed kind goes back with them
  const settings = ({ kind, properties, validations }: FormFieldType) => ({
    kind,
    properties,
    validations
  })
  const [a, b, c] = [from.field, to.field, current.field]
  const field = mergeValue(a, b, c) as FormFieldType
  if (a.kind !== b.kind || a.kind !== c.kind)
    Object.assign(field, settings(deepEqual(settings(a), settings(c)) ? b : c))
  return {
    id: current.id,
    groupId: mergeValue(from.groupId, to.groupId, current.groupId) as string | undefined,
    field
  }
}

function mergeFields(from: Draft, to: Draft, current: Draft): FormFieldType[] {
  const rows = mergeList(
    toRows(from.fields),
    toRows(to.fields),
    toRows(current.fields),
    ({ id }) => id,
    mergeRow
  ).items

  // A form has room for one of these, and the person may have added their own by now
  const own = new Set(allFields(current.fields).map(({ id }) => id))
  const isExtra = ({ id, field }: Row) =>
    [FieldKindEnum.WELCOME, FieldKindEnum.PAYMENT].includes(field.kind) &&
    !own.has(id) &&
    rows.some(row => row.id !== id && row.field.kind === field.kind)
  const collapsed = current.fields.filter(({ isCollapsed }) => isCollapsed).map(({ id }) => id)
  return toFields(
    rows.filter(row => !isExtra(row)),
    new Set(collapsed)
  )
}

function mergeStep(from: Draft, to: Draft, current: Draft): Draft {
  // Lists that didn't change keep their identity, so the builder doesn't save them again
  const list = <T>(key: 'logics' | 'variables' | 'hiddenFields', idOf: (item: T) => string): T[] =>
    from[key] === to[key]
      ? (current[key] as T[])
      : mergeList(
          from[key] as T[],
          to[key] as T[],
          current[key] as T[],
          idOf,
          (a, b, c) => mergeValue(a, b, c) as T
        ).items

  const merged: Draft = {
    fields: from.fields === to.fields ? current.fields : mergeFields(from, to, current),
    logics: list('logics', ({ fieldId }: Draft['logics'][number]) => fieldId),
    variables: list('variables', ({ id }: Draft['variables'][number]) => id),
    hiddenFields: list('hiddenFields', ({ id }: Draft['hiddenFields'][number]) => id),
    theme: mergeValue(from.theme, to.theme, current.theme) as Draft['theme'],
    settings: mergeValue(from.settings, to.settings, current.settings) as Draft['settings']
  }
  const fields = merged.fields === current.fields ? current.fields : refreshLabels(merged)
  // Rules that the edit had, and rules the person added since, for questions that are gone now
  const next = { ...merged, fields }
  const { logics } = dropBrokenRules(to, next)
  return { ...next, logics: dropBrokenRules(current, { ...next, logics }).logics }
}

export function undoSteps(steps: Step[], current: Draft): Draft {
  return steps.reduceRight((draft, { before, after }) => mergeStep(after, before, draft), current)
}

export function redoSteps(steps: Step[], current: Draft): Draft {
  return steps.reduce((draft, { before, after }) => mergeStep(before, after, draft), current)
}
