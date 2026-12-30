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
