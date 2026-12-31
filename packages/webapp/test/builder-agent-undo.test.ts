// @vitest-environment jsdom
import { FieldKindEnum, FormTheme } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import {
  type Draft,
  allFields,
  displaySettings,
  isEnding,
  isWelcome,
  plainTitle
} from '../src/pages/form/Builder/Agent/draft'
import { type EditName, applyEdit } from '../src/pages/form/Builder/Agent/edits'
import { dropBrokenRules } from '../src/pages/form/Builder/Agent/logic'
import { type Step, redoSteps, undoSteps } from '../src/pages/form/Builder/Agent/undo'

// Replies of random edits, undone and redone. The seed is in the name of a test, so a failure can be
// run again.
const SEEDS = Array.from({ length: 100 }, (_, i) => i + 1)

// mulberry32
function randomOf(seed: number) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const below = (max: number) => Math.floor(next() * max)
  return { below, pick: <T>(list: T[]): T => list[below(list.length)] }
}
type Random = ReturnType<typeof randomOf>

const field = (id: string, kind: FieldKindEnum, properties: object = {}) =>
  ({ id, kind, title: id, properties, validations: {} }) as Any
const choices = ['x', 'y'].map(id => ({ id, label: id }))

const start = (): Draft => ({
  fields: [
    field('hello', FieldKindEnum.WELCOME),
    field('name', FieldKindEnum.SHORT_TEXT),
    field('pick', FieldKindEnum.MULTIPLE_CHOICE, { choices }),
    field('group', FieldKindEnum.GROUP, {
      fields: [field('in1', FieldKindEnum.EMAIL), field('in2', FieldKindEnum.NUMBER)]
    }),
    field('age', FieldKindEnum.NUMBER),
    field('end1', FieldKindEnum.THANK_YOU),
    field('end2', FieldKindEnum.THANK_YOU)
  ],
  logics: [],
  variables: [{ id: 'score', name: 'Score', kind: 'number', value: 0 }],
  hiddenFields: [{ id: 'source', name: 'source' }],
  theme: { fontFamily: 'Inter', backgroundColor: '#ffffff' } as FormTheme,
  settings: displaySettings({})
})

let count = 0

function randomEdit(draft: Draft, { below, pick }: Random): [EditName, object] {
  const ids = allFields(draft.fields).map(({ id }) => id)
  const text = `text ${++count}`
  const kinds = ['email', 'number', 'short_text', 'thank_you', 'welcome', 'payment', 'date']
  const question = () => ({ kind: pick(kinds), title: `${text}.${below(100)}` })
  const place = () => ({ [pick(['after', 'before', 'groupId'])]: pick(ids) })

  return pick<() => [EditName, object]>([
    () => ['add_questions', { questions: [question(), question()], ...(below(3) && place()) }],
    () => [
      'add_questions',
      { questions: [{ kind: 'group', title: text, questions: [question()] }] }
    ],
    () => ['update_questions', { questions: [{ id: pick(ids), title: text }] }],
    () => ['update_questions', { questions: [{ id: pick(ids), kind: pick(kinds) }] }],
    () => ['update_questions', { questions: [{ id: pick(ids), required: !!below(2) }] }],
    () => [
      'update_questions',
      { questions: [{ id: 'pick', choices: [pick(choices), { label: text }] }] }
    ],
    () => ['move_questions', { ids: [pick(ids), pick(ids)], ...place() }],
    () => ['move_questions', { ids: [pick(ids)], ...place() }],
    () => ['delete_questions', { ids: [pick(ids)] }],
    () => [
      'set_logic',
      {
        questionId: pick(ids),
        ...(below(2) && { next: pick([...ids, null]) }),
        rules: [
          { comparison: 'is_not_empty', action: 'navigate', goTo: pick(ids) },
          {
            comparison: 'is_empty',
            action: 'calculate',
            variableId: pick(draft.variables)?.id,
            operator: 'addition',
            amount: 1
          }
        ].slice(below(2), 1 + below(2))
      }
    ],
    () => ['update_variables', { set: [{ name: text, kind: 'number', value: below(9) }] }],
    () => ['update_variables', { delete: [pick(draft.variables)?.id] }],
    () => ['update_hidden_fields', { set: [{ id: pick(draft.hiddenFields)?.id, name: text }] }],
    () => ['update_theme', { buttonBackground: `#00000${below(10)}` }],
    () => ['update_theme', { backgroundImage: text }],
    () => [
      'update_questions',
      { questions: [{ id: id(), image: pick([null, { id: text }, { layout: 'cover' }]) }] }
    ],
    () => ['update_display_settings', { linkPreviewImage: pick([null, text]) }],
    () => ['update_display_settings', { enableProgress: !!below(2), submitButtonText: text }]
  ])()
}

function randomSteps(from: Draft, length: number, random: Random): Step[] {
  const steps: Step[] = []
  for (let tries = 0; steps.length < length && tries < 200; tries++) {
    const before = steps[steps.length - 1]?.after ?? from
    try {
      const [name, input] = randomEdit(before, random)
      steps.push({
        before,
        after: applyEdit(before, name, input, id => `https://photos.test/${id}`).draft
      })
    } catch {
      // Refused, as the model would hear
    }
  }
  return steps
}

const last = (steps: Step[]) => steps[steps.length - 1].after
const ids = ({ fields }: Draft) => allFields(fields).map(({ id }) => id)
// What is stored: without what only the builder keeps, and without what is not set
const stored = (draft: Draft) =>
  JSON.parse(JSON.stringify(draft, (key, value) => (key === 'isCollapsed' ? undefined : value)))

function expectValid(draft: Draft) {
  const all = ids(draft)
  expect(new Set(all).size).toBe(all.length)
  const kinds = draft.fields.map(field => (isWelcome(field) ? 0 : isEnding(field) ? 2 : 1))
  expect(kinds).toEqual([...kinds].sort())
  expect(kinds.filter(kind => kind === 0).length).toBeLessThan(2)
  expect(allFields(draft.fields).filter(({ kind }) => kind === 'payment').length).toBeLessThan(2)
  expect(draft.logics.every(({ fieldId }) => all.includes(fieldId))).toBe(true)
  expect(new Set(draft.logics.map(({ fieldId }) => fieldId)).size).toBe(draft.logics.length)
  // No rule that leads back, or to something that is gone
  expect(dropBrokenRules({ ...draft, logics: [] }, draft).logics).toEqual(draft.logics)
}

test.each(SEEDS)('undo and redo bring back exactly what was there (seed %i)', seed => {
  const random = randomOf(seed)
  // A form that has been worked on, so that it has logic to lose
  const from = last(randomSteps(start(), 8, random))
  const steps = randomSteps(from, 1 + random.below(6), random)

  const undone = undoSteps(steps, last(steps))
  expect(stored(undone)).toEqual(stored(from))
  expect(stored(redoSteps(steps, undone))).toEqual(stored(last(steps)))
})

test.each(SEEDS)('undo keeps what the person did after the reply (seed %i)', seed => {
  const random = randomOf(seed + 1000)
  const from = last(randomSteps(start(), 8, random))
  const steps = randomSteps(from, 1 + random.below(6), random)
  const own = randomSteps(last(steps), 1 + random.below(4), random)
  const current = last(own)

  const undone = undoSteps(steps, current)
  const redone = redoSteps(steps, undone)
  for (const draft of [undone, redone]) {
    expectValid(draft)
    const known = ids(last(steps))
    const added = ids(current).filter(id => !known.includes(id))
    expect(ids(draft)).toEqual(expect.arrayContaining(added))
    // Titles they wrote
    for (const id of ids(current)) {
      const title = (d: Draft) => plainTitle(allFields(d.fields).find(field => field.id === id))
      if (title(current) !== title(last(steps))) expect(title(draft)).toBe(title(current))
    }
  }
})
