// @vitest-environment jsdom
import { FieldKindEnum, FormTheme } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import { deepEqual } from '@heyform-inc/utils'

import { describeForm } from '../src/pages/form/Builder/Agent/describe'
import { type Draft, allFields, displaySettings } from '../src/pages/form/Builder/Agent/draft'
import { type EditName, applyEdit } from '../src/pages/form/Builder/Agent/edits'
import { type Step, redoSteps, undoSteps } from '../src/pages/form/Builder/Agent/undo'
import type { FormFieldType } from '../src/types'

const field = (id: string, kind: FieldKindEnum, title = id, more = {}) =>
  // The way a saved form comes back from the server, where what is missing is null
  ({ id, kind, title, description: null, properties: null, validations: null, ...more }) as Any

const pets = field('pets', FieldKindEnum.MULTIPLE_CHOICE, 'Which pets?', {
  properties: {
    allowMultiple: false,
    choices: [
      { id: 'cat', label: 'Cat' },
      { id: 'dog', label: 'Dog' }
    ]
  }
})

function draft(more: Partial<Draft> = {}): Draft {
  return {
    fields: [
      field('hello', FieldKindEnum.WELCOME),
      field('name', FieldKindEnum.SHORT_TEXT, 'Your name?'),
      pets,
      field('walks', FieldKindEnum.NUMBER, 'Walks a day?'),
      field('end', FieldKindEnum.THANK_YOU)
    ],
    logics: [],
    variables: [{ id: 'score', name: 'Score', kind: 'number', value: 0 }],
    hiddenFields: [{ id: 'h', name: 'source' }],
    theme: { fontFamily: 'Inter', backgroundColor: '#fff' } as FormTheme,
    settings: displaySettings({}),
    ...more
  }
}

const ids = ({ fields }: Draft) => allFields(fields).map(({ id }) => id)
const get = ({ fields }: Draft, id: string) => allFields(fields).find(f => f.id === id)!
const photoURL = (id: string) => {
  if (id === 'made-up') throw new Error('There is no photo "made-up"')
  return `https://images.unsplash.com/${id}`
}
const edit = (from: Draft, name: EditName, input: object) => applyEdit(from, name, input, photoURL)
const problems = (output: unknown) => (output as { problems?: string[] }).problems ?? []

const skipWalks = {
  questionId: 'pets',
  rules: [{ comparison: 'is', value: 'cat', action: 'navigate', goTo: 'end' }]
}

test('the model reads a form without what is not set', () => {
  const form = describeForm(draft(), { name: 'Pets', selectedId: 'pets' }) as Any
  expect(form.selectedQuestionId).toBe('pets')
  expect(form.questions[2]).toEqual({
    id: 'pets',
    kind: 'multiple_choice',
    title: 'Which pets?',
    allowMultiple: false,
    choices: [
      { id: 'cat', label: 'Cat' },
      { id: 'dog', label: 'Dog' }
    ]
  })
  expect(JSON.stringify(form)).not.toContain('null')

  const one = describeForm(draft(), {}, ['name', 'gone']) as Any
  expect(one.questions.map((q: FormFieldType) => q.id)).toEqual(['name'])
  expect(one.missing).toEqual(['gone'])
})

test('a long form is outlined, and its questions can be read on their own', () => {
  const fields = Array.from({ length: 300 }, (_, i) =>
    field(`q${i}`, FieldKindEnum.SHORT_TEXT, 'x'.repeat(300))
  )
  const form = describeForm(draft({ fields }), {}) as Any
  expect(form.note).toContain('long')
  expect(form.questions).toHaveLength(300)
  expect(form.questions[0].title).toHaveLength(100)
})

test('new questions go where they were asked for, between the welcome page and the endings', () => {
  const added = edit(draft(), 'add_questions', {
    questions: [
      { kind: 'thank_you', title: 'Bye' },
      { kind: 'email', title: 'Email?', required: true }
    ]
  })
  const [email, , bye] = ids(added.draft).slice(4)
  expect(ids(added.draft).slice(0, 4)).toEqual(['hello', 'name', 'pets', 'walks'])
  expect(get(added.draft, email)).toMatchObject({
    kind: 'email',
    title: 'Email?',
    validations: { required: true }
  })
  expect(get(added.draft, bye).kind).toBe('thank_you')

  const after = edit(draft(), 'add_questions', {
    after: 'name',
    questions: [{ kind: 'multiple_choice', title: 'Colour?', choices: [{ label: 'Red' }] }]
  })
  expect(ids(after.draft)[2]).toBe(after.selectId)
  expect(get(after.draft, after.selectId!).properties!.choices).toHaveLength(1)

  const place = { after: 'gone', questions: [{ kind: 'email', title: 'Email?' }] }
  expect(() => edit(draft(), 'add_questions', place)).toThrow('There is no question "gone"')
  const welcome = { questions: [{ kind: 'welcome', title: 'Again' }] }
  expect(() => edit(draft(), 'add_questions', welcome)).toThrow('only have one welcome')
})

test('questions can be put in a group and moved out of it', () => {
  const { draft: grouped, selectId } = edit(draft(), 'add_questions', {
    questions: [{ kind: 'group', title: 'More', questions: [{ kind: 'email', title: 'Email?' }] }]
  })
  const email = ids(grouped)[ids(grouped).indexOf(selectId!) + 1]
  const into = edit(grouped, 'move_questions', { ids: ['name'], groupId: selectId }).draft
  expect(ids(into)).toEqual(['hello', 'pets', 'walks', selectId, email, 'name', 'end'])
  const out = edit(into, 'move_questions', { ids: [email], before: 'pets' }).draft
  expect(ids(out)).toEqual(['hello', email, 'pets', 'walks', selectId, 'name', 'end'])
  const both = edit(into, 'move_questions', { ids: [selectId, 'name'], after: 'hello' }).draft
  expect(ids(both)).toEqual(['hello', selectId, email, 'name', 'pets', 'walks', 'end'])
  expect(() => edit(into, 'move_questions', { ids: [selectId], after: 'name' })).toThrow(
    "can't be moved next to or into themselves"
  )
})

test('changing options keeps the ones that stay, with their IDs', () => {
  const { draft: next } = edit(draft(), 'update_questions', {
    questions: [
      { id: 'pets', choices: [{ id: 'dog', label: 'A dog' }, { label: 'Fish' }], allowOther: true }
    ]
  })
  const { choices, allowOther } = get(next, 'pets').properties!
  expect(choices![0]).toEqual({ id: 'dog', label: 'A dog' })
  expect(choices![1]).toMatchObject({ label: 'Fish' })
  expect(choices![1].id).toBeTruthy()
  expect(allowOther).toBe(true)
})

test('text from the model only keeps the markup someone could type, and real references', () => {
  const title = (value: string) =>
    get(
      edit(draft(), 'update_questions', { questions: [{ id: 'walks', title: value }] }).draft,
      'walks'
    ).title as string

  const html = title('Hi {{question:name}} <img src=x onerror=alert(1)><b>you</b>')
  expect(html).toContain('data-mention="name"')
  expect(html).toContain('@Your name?')
  expect(html).toContain('<b>you</b>')
  expect(html).not.toContain('<img')
  expect(title('{{hidden:source}}')).toContain('data-hiddenfield="source"')
  expect(() => title('Hi {{question:gone}}')).toThrow('There is no question "gone"')

  // The model reads it back the way it wrote it
  const mentioned = draft({
    fields: [...draft().fields.slice(0, 3), field('walks', FieldKindEnum.NUMBER, html)]
  })
  const read = describeForm(mentioned, {}, ['walks']) as Any
  expect(read.questions[0].title).toContain('Hi {{question:name}}')
})

test('an inserted answer follows the title of its question', () => {
  const mention = '{{question:name}}, how many walks?'
  const one = edit(draft(), 'update_questions', { questions: [{ id: 'walks', title: mention }] })
  const two = edit(one.draft, 'update_questions', { questions: [{ id: 'name', title: 'Who?' }] })
  expect(get(two.draft, 'walks').title).toContain('@Who?')
})

test('logic only leads ahead and only compares what the question can answer', () => {
  const { draft: next } = edit(draft(), 'set_logic', skipWalks)
  expect(next.logics).toMatchObject([
    {
      fieldId: 'pets',
      payloads: [
        {
          condition: { comparison: 'is', expected: 'cat' },
          action: { kind: 'navigate', fieldId: 'end' }
        }
      ]
    }
  ])

  const rule = (more: object) => ({ ...skipWalks, rules: [{ ...skipWalks.rules[0], ...more }] })
  expect(() => edit(draft(), 'set_logic', rule({ goTo: 'name' }))).toThrow('after "Which pets?"')
  expect(() => edit(draft(), 'set_logic', rule({ value: 'bird' }))).toThrow('cat, dog')
  expect(() => edit(draft(), 'set_logic', rule({ comparison: 'greater_than' }))).toThrow(
    'can only be compared with'
  )
  const calculate = { action: 'calculate', variableId: 'score', operator: 'division', amount: 0 }
  expect(() => edit(draft(), 'set_logic', rule(calculate))).toThrow("Can't divide by 0")

  expect(edit(next, 'set_logic', { questionId: 'pets', rules: [] }).draft.logics).toEqual([])
})

test('rules that an edit breaks go, and the model hears about it', () => {
  const { draft: next } = edit(draft(), 'set_logic', {
    ...skipWalks,
    rules: [{ ...skipWalks.rules[0], goTo: 'walks' }]
  })
  const deleted = edit(next, 'delete_questions', { ids: ['walks'] })
  expect(deleted.draft.logics).toEqual([])
  expect(problems(deleted.output)[0]).toContain('no longer worked')
  expect(deleted.selectId).toBe('pets')

  const all = { ids: ['name', 'pets', 'walks'] }
  expect(() => edit(draft(), 'delete_questions', all)).toThrow('at least one question')
})

test('variables, hidden fields, theme and display settings', () => {
  const variables = edit(draft(), 'update_variables', {
    set: [
      { id: 'score', name: 'Points', kind: 'string', value: '5' },
      { name: 'Note', kind: 'string', value: '' }
    ]
  }).draft.variables
  // The kind of an existing one stays
  expect(variables[0]).toEqual({ id: 'score', name: 'Points', kind: 'number', value: 5 })
  expect(variables[1]).toMatchObject({ name: 'Note', kind: 'string', value: '' })

  const twice = { set: [{ name: 'source' }] }
  expect(() => edit(draft(), 'update_hidden_fields', twice)).toThrow('needs its own name')

  const gradient = { backgroundGradient: { angle: 90, colors: ['#000', '#112233'] } }
  const { theme } = edit(draft(), 'update_theme', gradient).draft
  expect(theme.backgroundImage).toBe('linear-gradient(90deg, #000, #112233)')
  expect(theme.backgroundColor).toBe('#fff')
  const color = { buttonBackground: 'url(https://evil.example)' }
  expect(() => edit(draft(), 'update_theme', color)).toThrow('is not a hex color')
  expect(() => edit(draft(), 'update_theme', { fontFamily: 'Wingdings' })).toThrow('no font')

  const { settings } = edit(draft(), 'update_display_settings', { submitButtonText: ' Go ' }).draft
  expect(settings).toMatchObject({ submitButtonText: 'Go', enableSubmitButtonText: true })
})

function steps(start: Draft, ...edits: [EditName, object][]) {
  let after = start
  const list: Step[] = edits.map(([name, input]) => {
    const before = after
    after = edit(before, name, input).draft
    return { before, after }
  })
  return { list, after }
}

test('undo takes back a whole reply, and redo brings it back', () => {
  const { list, after } = steps(
    draft(),
    ['set_logic', skipWalks],
    ['update_questions', { questions: [{ id: 'name', kind: 'email', title: 'Email?' }] }],
    ['move_questions', { ids: ['walks'], before: 'name' }],
    ['delete_questions', { ids: ['pets'] }],
    ['update_theme', { backgroundColor: '#000000' }],
    ['update_display_settings', { enableProgress: true }]
  )
  const undone = undoSteps(list, after)
  expect(ids(undone)).toEqual(ids(draft()))
  expect(get(undone, 'name')).toMatchObject({ kind: 'short_text', title: 'Your name?' })
  expect(undone.logics).toEqual(list[0].after.logics.slice(0, 0))
  expect(undone.theme).toEqual(draft().theme)
  expect(undone.settings).toEqual(draft().settings)

  const redone = redoSteps(list, undone)
  expect(ids(redone)).toEqual(ids(after))
  expect(get(redone, 'name').kind).toBe('email')
  expect(redone.theme.backgroundColor).toBe('#000000')
})

test('undo leaves alone what the person changed since', () => {
  const { list, after } = steps(
    draft(),
    ['add_questions', { questions: [{ kind: 'email', title: 'Email?' }] }],
    ['add_questions', { questions: [{ kind: 'url', title: 'Website?' }] }],
    ['update_questions', { questions: [{ id: 'pets', title: 'Pets?', required: true }] }],
    ['delete_questions', { ids: ['walks'] }]
  )
  const [email, website] = ids(after).slice(3, 5)
  // They rewrote one of the new questions and the title of an old one, and added their own
  const own = field('own', FieldKindEnum.DATE, 'When?')
  const current: Draft = {
    ...after,
    fields: after.fields.flatMap(f =>
      f.id === email
        ? [{ ...f, title: 'Work email?' }]
        : f.id === 'pets'
          ? [{ ...f, title: 'All pets?' }, own]
          : [f]
    )
  }
  const undone = undoSteps(list, current)
  expect(ids(undone)).not.toContain(website)
  expect(ids(undone)).toEqual(expect.arrayContaining(['own', 'walks', email]))
  expect(get(undone, email).title).toBe('Work email?')
  expect(get(undone, 'pets').title).toBe('All pets?')
  expect(get(undone, 'pets').validations?.required).toBeFalsy()
  expect(ids(undone)[ids(undone).length - 1]).toBe('end')
  expect(deepEqual(undone.variables, current.variables)).toBe(true)
})

test('undo keeps a payment the person added in place of the one that was deleted', () => {
  const pay = (id: string) => field(id, FieldKindEnum.PAYMENT)
  const start = draft({ fields: [field('name', FieldKindEnum.SHORT_TEXT), pay('old')] })
  const { list, after } = steps(start, ['delete_questions', { ids: ['old'] }])
  const group = field('group', FieldKindEnum.GROUP, 'More', {
    properties: { fields: [pay('own')] }
  })
  const undone = undoSteps(list, { ...after, fields: [...after.fields, group] })
  expect(ids(undone)).toEqual(['name', 'group', 'own'])
})

test('the model sets, reads and clears a placeholder', () => {
  const set = edit(draft(), 'update_questions', {
    questions: [
      { id: 'walks', placeholder: 'e.g. 2' },
      { id: 'pets', placeholder: 'e.g. Cat' }
    ]
  })
  const read = (from: Draft) => (describeForm(from, {}, ['walks']) as Any).questions[0]

  expect(read(set.draft).placeholder).toBe('e.g. 2')
  expect(get(set.draft, 'pets').properties).not.toHaveProperty('placeholder')
  expect(problems(set.output)).toEqual([expect.stringContaining('has no placeholder')])

  const cleared = edit(set.draft, 'update_questions', {
    questions: [{ id: 'walks', placeholder: '' }]
  })
  expect(read(cleared.draft).placeholder).toBeUndefined()
})

test('photos go with questions, on choices, behind the form and in its link preview', () => {
  const first = edit(draft(), 'add_questions', {
    questions: [
      {
        kind: 'picture_choice',
        title: 'Which cup?',
        image: { id: 'cafe', layout: 'cover', brightness: -40 },
        choices: [{ label: 'Red', image: 'red' }, { label: 'Blue' }]
      }
    ]
  })
  const cup = first.selectId!
  const url = 'https://images.unsplash.com'
  expect(get(first.draft, cup)).toMatchObject({
    layout: { mediaType: 'image', mediaUrl: `${url}/cafe`, align: 'cover', brightness: -40 },
    properties: { choices: [{ label: 'Red', image: `${url}/red` }, { label: 'Blue' }] }
  })
  // The model hears that there is one, without the address
  const [described] = (first.output as Any).added
  expect(described.image).toEqual({ layout: 'cover', brightness: -40 })
  expect(described.choices.map((choice: Any) => choice.hasImage)).toEqual([true, undefined])

  // Another layout keeps the photo, and other words keep the photos of the choices
  const { choices } = get(first.draft, cup).properties!
  const [red, blue] = choices!
  const second = edit(first.draft, 'update_questions', {
    questions: [
      {
        id: cup,
        image: { layout: 'split_left' },
        choices: [
          { id: red.id, label: 'Dark red' },
          { id: blue.id, label: 'Blue', image: 'blue' }
        ]
      }
    ]
  }).draft
  expect(get(second, cup)).toMatchObject({
    layout: { mediaUrl: `${url}/cafe`, align: 'split_left', brightness: -40 },
    properties: { choices: [{ label: 'Dark red', image: `${url}/red` }, { image: `${url}/blue` }] }
  })
  const third = edit(second, 'update_questions', {
    questions: [{ id: cup, image: null, choices: [{ id: red.id, label: 'Red', image: null }] }]
  }).draft
  expect(get(third, cup).layout).toEqual({})
  expect(get(third, cup).properties!.choices).toEqual([{ id: red.id, label: 'Red' }])

  const theme = edit(draft(), 'update_theme', { backgroundPhoto: 'sea', backgroundBrightness: -20 })
  expect(theme.draft.theme).toMatchObject({
    backgroundImage: `${url}/sea`,
    backgroundBrightness: -20
  })
  const preview = edit(draft(), 'update_display_settings', { linkPreviewPhoto: 'sea' })
  expect(preview.draft.settings.metaOGImageUrl).toBe(`${url}/sea`)
  expect(JSON.stringify(preview.output)).not.toContain(url)
  const cleared = edit(preview.draft, 'update_display_settings', { linkPreviewPhoto: null })
  expect(cleared.draft.settings.metaOGImageUrl).toBe('')
})

test('a photo that does not fit is refused or left out', () => {
  const update = (question: object) => edit(draft(), 'update_questions', { questions: [question] })
  expect(() => update({ id: 'name', image: { id: 'made-up' } })).toThrow('There is no photo')
  expect(() => update({ id: 'name', image: { layout: 'cover' } })).toThrow('has no image')
  const both = {
    backgroundPhoto: 'sea',
    backgroundGradient: { angle: 0, colors: ['#fff', '#000'] }
  }
  expect(() => edit(draft(), 'update_theme', both)).toThrow('Give either')

  const { draft: next, output } = update({
    id: 'pets',
    choices: [{ id: 'cat', label: 'Cat', image: 'cat' }]
  })
  expect(get(next, 'pets').properties!.choices).toEqual([{ id: 'cat', label: 'Cat' }])
  expect(problems(output)).toEqual([expect.stringContaining('no images on its choices')])
})
