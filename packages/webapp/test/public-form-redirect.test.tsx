// @vitest-environment jsdom
import { FieldKindEnum, type FormModel } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'

import { initI18n } from '../../form-renderer/src/i18n'
import { Renderer } from '../src/pages/form/Render/components/Renderer'

vi.mock('../src/pages/form/Render/service/endpoint', () => ({
  EndpointService: { openForm: async () => 'token', completeSubmission: async () => ({}) }
}))

let root: Root

afterEach(async () => {
  vi.unstubAllGlobals()
  await act(async () => root.unmount())
  vi.useRealTimers()
})

test.each([
  ['https://example.com/done', 'https://example.com/done'],
  ['http://example.com/done', 'http://example.com/done'],
  ['example.com/done', 'https://example.com/done'],
  ['javascript:alert(1)', ''],
  ['data:text/html,hello', ''],
  ['ftp://example.com', '']
] as const)('public form completion with %s', async (redirectUrl, expected) => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, { heyform: { device: {} } })
  initI18n()
  vi.useFakeTimers()
  const form = {
    id: 'survey',
    settings: { active: true },
    logics: [],
    variables: [],
    fields: [
      { id: 'q', kind: FieldKindEnum.SHORT_TEXT, title: 'Name' },
      {
        id: 'end',
        kind: FieldKindEnum.THANK_YOU,
        title: 'Done',
        properties: { redirectOnCompletion: true, redirectUrl, redirectDelay: 2 }
      }
    ]
  } as FormModel
  const container = document.createElement('div')
  root = createRoot(container)
  await act(async () => root.render(<Renderer form={form} query={{}} locale="en" />))
  await act(async () =>
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true }))
  )
  expect(container.querySelector('.heyform-thank-you')).toBeTruthy()

  const location = { href: '' }
  vi.stubGlobal('window', { location })
  vi.advanceTimersByTime(1999)
  expect(location.href).toBe('')
  vi.advanceTimersByTime(1)
  expect(location.href).toBe(expected)
})
