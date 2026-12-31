// @vitest-environment jsdom
import { initI18n } from '@heyform-inc/form-renderer'
import { FieldKindEnum, type FormModel } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'

import { EndpointService } from '../src/pages/form/Render/service/endpoint'

import { Renderer } from '../src/pages/form/Render/components/Renderer'

vi.mock('../src/pages/form/Render/service/endpoint', () => ({
  EndpointService: { openForm: vi.fn(), completeSubmission: vi.fn(async () => ({})) }
}))
vi.mock('@/services', () => ({ UploadService: {} }))

test('time spent on welcome counts from receipt of the open token', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, { heyform: { device: { mobile: false } } })
  initI18n()
  vi.useFakeTimers()
  const form = {
    id: 'timed',
    settings: { active: true, enableTimeLimit: true, timeLimit: 10 },
    fields: [
      { id: 'welcome', kind: FieldKindEnum.WELCOME, title: 'Welcome' },
      { id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: 'Name' }
    ]
  } as FormModel
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const token = Promise.withResolvers<string>()
  vi.mocked(EndpointService.openForm).mockReturnValue(token.promise)

  try {
    await act(async () => root.render(<Renderer form={form} locale="en" query={{}} />))
    await act(async () => {
      vi.advanceTimersByTime(2000)
      token.resolve('token')
    })
    await act(async () => {
      vi.advanceTimersByTime(6500)
      container.querySelector<HTMLButtonElement>('.heyform-welcome button[type="submit"]')!.click()
    })
    expect(container.querySelector('.heyform-countdown')?.textContent).toBe('00:04')
    await act(async () => {
      vi.advanceTimersByTime(3500)
    })
    expect(EndpointService.openForm).toHaveBeenCalledOnce()
    expect(EndpointService.completeSubmission).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ openToken: 'token', partialSubmission: true })
    )
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
  }
})
