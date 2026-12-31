// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SubmissionService } from '../src/services'

import i18n from '../src/i18n'
import { isAnswerEditable, toAnswerValue } from '../src/pages/form/Submissions/AnswerEditor'
import { SubmissionAnswer } from '../src/pages/form/Submissions/SubmissionAnswer'

vi.mock('@/utils', async original => ({
  ...(await original<typeof import('../src/utils')>()),
  useParam: () => ({ formId: 'form' })
}))

let root: Root
let container: HTMLDivElement

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  await i18n.changeLanguage('en')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

const choices = [
  { id: 'a', label: 'Red' },
  { id: 'b', label: 'Blue' }
]
const color: any = {
  id: 'color',
  kind: FieldKindEnum.MULTIPLE_CHOICE,
  title: ['Color'],
  properties: { choices, allowOther: true }
}

async function render(field: any, value: any, edits: any[] = []) {
  const answers = value === undefined ? [] : [{ id: field.id, kind: field.kind, value }]
  const onChange = vi.fn(async () => undefined)
  await act(async () =>
    root.render(
      <SubmissionAnswer
        submission={{ id: 's1', answers, edits } as any}
        field={field}
        onChange={onChange}
      />
    )
  )
  return onChange
}

const button = (name: string) =>
  Array.from(container.querySelectorAll('button')).find(
    row => (row.getAttribute('aria-label') || row.textContent) === name
  )
const click = (name: string) => act(async () => button(name)!.click())

test('changes a choice and saves it', async () => {
  const update = vi.spyOn(SubmissionService, 'updateAnswer').mockResolvedValue(true as any)
  const onChange = await render(color, { value: ['a'] })

  expect(button('Edited')).toBeUndefined()
  await click('Edit: Color')
  await click('Blue')
  await click('Save')

  expect(update).toHaveBeenCalledWith({
    formId: 'form',
    submissionId: 's1',
    answer: { id: 'color', value: { value: ['b'] } }
  })
  expect(onChange).toHaveBeenCalledOnce()
  expect(button('Save')).toBeUndefined()
})

test('keeps the editor open with the reason when the server refuses the answer', async () => {
  vi.spyOn(SubmissionService, 'updateAnswer').mockRejectedValue(new Error('This field is required'))
  const onChange = await render(color, { value: ['a'] })

  await click('Edit: Color')
  await click('Save')
  expect(container.querySelector('[role=alert]')?.textContent).toBe('This field is required')
  expect(onChange).not.toHaveBeenCalled()

  await click('Cancel')
  await click('Edit: Color')
  expect(container.querySelector('[role=alert]')).toBeNull()
})

test('shows who changed an answer and what it was, newest first', async () => {
  const from = {
    id: 'color',
    kind: color.kind,
    properties: { choices: [{ id: 'gone', label: 'Green' }] },
    value: { value: ['gone'] }
  }
  const to = { id: 'color' }
  await render(color, { value: ['b'] }, [
    { from: null, to, editorName: 'Ada', editedAt: 1798600000, source: 'dashboard' },
    { from, to, editedAt: 1798610000, source: 'api' },
    { from, to: { id: 'other' }, editorName: 'Else', editedAt: 1798620000, source: 'api' }
  ])

  expect(container.querySelector('ol')).toBeNull()
  await click('Edited')
  const entries = Array.from(container.querySelectorAll('li')).map(row => row.textContent)
  expect(entries).toHaveLength(2)
  // An option that has since been removed from the question still shows its name.
  expect(entries[0]).toMatch(/^Deleted account · .+ · APIBeforeGreen$/)
  expect(entries[1]).toMatch(/^Ada · [^·]+BeforeNo answer$/)
})

test('answers only the respondent can give have no edit button', async () => {
  for (const kind of [
    FieldKindEnum.PAYMENT,
    FieldKindEnum.SIGNATURE,
    FieldKindEnum.FILE_UPLOAD,
    FieldKindEnum.HIDDEN_FIELDS,
    FieldKindEnum.VARIABLE,
    FieldKindEnum.IP_ADDRESS
  ]) {
    expect(isAnswerEditable({ kind } as any), kind).toBe(false)
  }
})

test('an answer with nothing filled in is saved as null', () => {
  const value = (kind: FieldKindEnum, input: any) => toAnswerValue({ kind } as any, input)

  expect(value(FieldKindEnum.SHORT_TEXT, '')).toBeNull()
  expect(value(FieldKindEnum.NUMBER, 0)).toBe(0)
  expect(value(FieldKindEnum.LEGAL_TERMS, false)).toBe(false)
  expect(value(FieldKindEnum.MULTIPLE_CHOICE, { value: [] })).toBeNull()
  // A blank "Other" is an answer where the question allows it.
  expect(value(FieldKindEnum.MULTIPLE_CHOICE, { value: [], other: '' })).toEqual({
    value: [],
    other: ''
  })
  expect(value(FieldKindEnum.FULL_NAME, { firstName: '', lastName: '' })).toBeNull()
  expect(value(FieldKindEnum.CHOICE_MATRIX, [])).toBeNull()
  expect(value(FieldKindEnum.INPUT_TABLE, [{ c: '' }, { c: 'x' }, {}])).toEqual([{ c: 'x' }])
})
