// @vitest-environment jsdom
import { ActionEnum, ComparisonEnum, FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act, createRef } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { FormRenderer, type FormRendererProps } from '../src/Renderer'
import { initI18n } from '../src/i18n'

const form = {
  id: 'navigation',
  settings: { locale: 'en', languages: ['fr'], enableProgress: true },
  translations: { fr: { skipped: { title: ['Question masquée'] } } },
  fields: [
    { id: 'welcome', kind: FieldKindEnum.WELCOME, title: ['Welcome'] },
    { id: 'first', kind: FieldKindEnum.SHORT_TEXT, title: ['First'] },
    { id: 'skipped', kind: FieldKindEnum.SHORT_TEXT, title: ['Skipped'] },
    { id: 'last', kind: FieldKindEnum.SHORT_TEXT, title: ['Last'] },
    { id: 'end', kind: FieldKindEnum.THANK_YOU, title: ['Done'] }
  ],
  logics: [
    {
      fieldId: 'first',
      payloads: [
        {
          id: 'skip',
          condition: { comparison: ComparisonEnum.IS, expected: 'skip' },
          action: { kind: ActionEnum.NAVIGATE, fieldId: 'last' }
        }
      ]
    }
  ]
} as FormRendererProps['form']

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, { heyform: { device: { mobile: false } } })
  initI18n()
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

function activeTitle() {
  return container.querySelector('.heyform-body-active h1')?.textContent
}

async function next(value?: string) {
  if (value) {
    const input = container.querySelector<HTMLInputElement>('.heyform-body-active input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('.heyform-body-active .heyform-submit-button')!
      .click()
  )
}

test('a builder jump survives changing language and answering a skipped question', async () => {
  const previewNavigationRef = createRef<(id: string) => void>()
  const onActiveFieldChange = vi.fn()
  const render = (locale: string) =>
    act(async () =>
      root.render(
        <FormRenderer
          form={form}
          locale={locale}
          previewNavigationRef={previewNavigationRef}
          onActiveFieldChange={onActiveFieldChange}
        />
      )
    )
  await render('en')
  await next()
  await next('skip')
  expect(activeTitle()).toBe('Last')

  await act(async () => previewNavigationRef.current!('skipped'))
  expect(activeTitle()).toBe('Skipped')
  await render('fr')
  expect(activeTitle()).toBe('Question masquée')
  await next('answer')
  expect(activeTitle()).toBe('Last')
  await next('finish')
  expect(activeTitle()).toBe('Done')
  expect(onActiveFieldChange.mock.calls.flat()).toEqual([
    'welcome',
    'first',
    'last',
    'skipped',
    'last',
    'end'
  ])

  // Backing out of the previewed branch restores the authored jump and the saved answer.
  await act(async () => previewNavigationRef.current!('skipped'))
  await act(async () =>
    container.querySelector<HTMLButtonElement>('.heyform-pagination-previous')!.click()
  )
  expect(activeTitle()).toBe('First')
  expect(container.querySelector<HTMLInputElement>('.heyform-body-active input')!.value).toBe(
    'skip'
  )
  await next()
  expect(activeTitle()).toBe('Last')
})

test('respondents keep the conditional route, progress and submitted answers', async () => {
  const onSubmit = vi.fn<NonNullable<FormRendererProps['onSubmit']>>(async () => {})
  await act(async () => root.render(<FormRenderer form={form} locale="en" onSubmit={onSubmit} />))
  await next()
  await next('skip')
  expect(activeTitle()).toBe('Last')
  expect(container.querySelector('.heyform-progress')?.textContent).toContain('50%')
  await next('finish')
  expect(activeTitle()).toBe('Done')
  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(onSubmit.mock.calls[0][0]).toEqual({ first: 'skip', last: 'finish' })
})

const shortText = (id: string, title: string) => ({
  id,
  kind: FieldKindEnum.SHORT_TEXT,
  title: [title]
})

async function renderPreview(previewForm: FormRendererProps['form'], initialFieldId: string) {
  const previewNavigationRef = createRef<(id: string) => void>()
  await act(async () =>
    root.render(
      <FormRenderer
        form={previewForm}
        locale="en"
        initialFieldId={initialFieldId}
        previewNavigationRef={previewNavigationRef}
      />
    )
  )
  return previewNavigationRef
}

test('backing out of a group child keeps the jump into that group', async () => {
  const groupForm = {
    id: 'group-jump',
    settings: { locale: 'en' },
    fields: [
      { ...shortText('a', 'A'), nextFieldId: 'c2' },
      {
        id: 'g',
        kind: FieldKindEnum.GROUP,
        title: ['Group'],
        properties: { fields: [shortText('c1', 'C1'), shortText('c2', 'C2')] }
      },
      shortText('d', 'D'),
      { id: 'end', kind: FieldKindEnum.THANK_YOU, title: ['Done'] }
    ]
  } as FormRendererProps['form']

  const previewNavigationRef = await renderPreview(groupForm, 'a')
  await act(async () => previewNavigationRef.current!('c2'))
  expect(activeTitle()).toBe('C2')

  await act(async () =>
    container.querySelector<HTMLButtonElement>('.heyform-pagination-previous')!.click()
  )
  expect(activeTitle()).toBe('Group')
  await next()
  expect(activeTitle()).toBe('C2')
  await next()
  expect(activeTitle()).toBe('D')
})

test('answering the question a preview opens at moves on to the question after it', async () => {
  const fields = [
    shortText('a', 'A'),
    shortText('b', 'B'),
    shortText('c', 'C'),
    shortText('d', 'D'),
    shortText('e', 'E'),
    { id: 'end', kind: FieldKindEnum.THANK_YOU, title: ['Done'] }
  ]
  // Once there is an answer, the unanswered first question ends the form, so the route shortens.
  const logics = [
    {
      fieldId: 'a',
      payloads: [
        {
          id: 'end-unless-yes',
          condition: { comparison: ComparisonEnum.IS_NOT, expected: 'yes' },
          action: { kind: ActionEnum.NAVIGATE, fieldId: 'end' }
        }
      ]
    }
  ]

  await renderPreview(
    { id: 'shortened', settings: { locale: 'en' }, fields, logics } as FormRendererProps['form'],
    'c'
  )
  expect(activeTitle()).toBe('C')
  await next('answer')
  expect(activeTitle()).toBe('D')
  await next('answer')
  expect(activeTitle()).toBe('E')

  // With nothing after the previewed question, answering it finishes instead of failing.
  await act(async () => root.unmount())
  root = createRoot(container)
  await renderPreview(
    {
      id: 'shortest',
      settings: { locale: 'en' },
      fields: [...fields.slice(0, 3), fields[5]],
      logics
    } as FormRendererProps['form'],
    'c'
  )
  await next('answer')
  expect(activeTitle()).toBe('Done')
})
