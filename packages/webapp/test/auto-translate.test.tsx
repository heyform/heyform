// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'

import { FormService } from '../src/services'

import i18n from '../src/i18n'
import { Builder } from '../src/pages/form/Builder'
import { useFormStore } from '../src/store'
import type { FormType } from '../src/types'

vi.mock('../src/pages/form/Builder/Translations/MobilePreview', () => ({
  MobilePreview: () => null
}))

test('auto translate applies each SSE item before completion and keeps streaming across builder views', async () => {
  await i18n.changeLanguage('en')
  vi.useFakeTimers()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, {
    heyform: { device: { mobile: false }, enableGoogleFonts: false },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  })
  const container = document.createElement('div')
  const root = createRoot(container)
  const french = { name: { title: 'Nom', _source: { title: 'Name' } } }
  useFormStore.getState().setForm({
    id: 'form',
    drafts: [{ id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: 'Full name' }],
    settings: { sourceLanguage: 'en', locale: 'en', languages: ['fr', 'ja', 'de'] },
    translations: { fr: french }
  } as FormType)
  function ConnectedBuilder() {
    const form = useFormStore(state => state.form)!
    return <Builder form={form} />
  }
  async function selectView(label: string) {
    const view = container.querySelector<HTMLButtonElement>(`nav button[aria-label="${label}"]`)!
    await act(async () => view.click())
  }
  const status = () => container.querySelector('[role="status"]')?.textContent
  let events!: ReadableStreamDefaultController<Uint8Array>
  const request = vi.fn(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            events = controller
          }
        }),
        { headers: { 'Content-Type': 'text/event-stream' } }
      )
  )
  vi.stubGlobal('fetch', request)
  function emitTranslation(language: string, value: string) {
    const data = { language, fieldId: 'name', key: 'title', source: 'Full name', value }
    events.enqueue(
      new TextEncoder().encode(`event: translation\ndata: ${JSON.stringify(data)}\n\n`)
    )
  }
  const detail = vi.spyOn(FormService, 'detail').mockResolvedValue({
    translations: { fr: french, ja: { name: { title: '氏名' } }, de: { name: { title: 'Name' } } }
  })
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <ConnectedBuilder />
        </MemoryRouter>
      )
    )
    await selectView('Translations')
    const button = () =>
      Array.from(container.querySelectorAll('button')).find(
        b => b.textContent === 'Auto translate'
      )!
    expect(button().disabled).toBe(false)
    expect(button().hasAttribute('aria-haspopup')).toBe(false)
    await act(async () => button().click())
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith(
      '/api/forms/form/translations/stream',
      expect.objectContaining({ method: 'POST' })
    )
    expect(button().disabled).toBe(true)
    expect(status()).toBe('Translating…')
    await act(async () => emitTranslation('ja', '氏名'))
    expect(container.querySelectorAll('[data-status="missing"]')).toHaveLength(1)
    expect(container.textContent).toContain('氏名')
    expect(detail).not.toHaveBeenCalled()

    await selectView('Questions')
    expect(status()).toBe('Translating…')
    await act(async () => emitTranslation('de', 'Name'))
    await act(async () => {
      events.enqueue(new TextEncoder().encode('event: done\ndata: {}\n\n'))
      events.close()
    })
    expect(status()).toBe('')
    await selectView('Translations')
    expect(container.querySelectorAll('[data-status="missing"]')).toHaveLength(0)
    expect(container.querySelectorAll('[data-status="outdated"]')).toHaveLength(1)
    expect(button().disabled).toBe(true)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(FormService.detail).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test('a broken stream delivers completed cells and surfaces the interruption without retrying', async () => {
  const saved = { language: 'ja', fieldId: 'name', key: 'title', source: 'Name', value: '氏名' }
  const request = vi.fn(
    async () =>
      new Response(`event: translation\ndata: ${JSON.stringify(saved)}\n\n`, {
        headers: { 'Content-Type': 'text/event-stream' }
      })
  )
  vi.stubGlobal('fetch', request)
  try {
    const receive = vi.fn()
    await expect(
      FormService.streamTranslations('form', new AbortController().signal, receive)
    ).rejects.toThrow('interrupted')
    expect(receive).toHaveBeenCalledWith(saved)
    expect(request).toHaveBeenCalledTimes(1)
  } finally {
    vi.unstubAllGlobals()
  }
})
