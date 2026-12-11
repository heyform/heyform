// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import i18n from '../src/i18n'
import { ThankYou as CanvasThankYou } from '../src/pages/form/Builder/Compose/Blocks/ThankYou'
import ThankYou, {
  getPastedEmbedUrl
} from '../src/pages/form/Builder/RightSidebar/Question/ThankYou'
import { StoreContext } from '../src/pages/form/Builder/store/context'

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
})

async function mount(properties: Record<string, any>) {
  const dispatch = vi.fn()
  const field = { id: 'end', kind: FieldKindEnum.THANK_YOU, title: 'Thanks', properties }

  await act(async () =>
    root.render(
      <StoreContext.Provider value={{ state: { fields: [field] } as any, dispatch }}>
        <ThankYou field={field as any} />
      </StoreContext.Provider>
    )
  )

  return dispatch
}

function switchFor(label: string) {
  const row = Array.from(container.querySelectorAll('label')).find(
    el => el.textContent === i18n.t(label)
  )!.parentElement!

  return row.querySelector<HTMLElement>('[role="switch"]')!
}

const savedProperties = (dispatch: ReturnType<typeof vi.fn>) =>
  dispatch.mock.calls.at(-1)![0].payload.updates.properties

test('pasted embed code keeps only the page the iframe loads', () => {
  const cases: Array<[string, string]> = [
    [
      '<iframe id="poster" src="https://example.com/poster/?a=1&amp;b=2" width="100%"></iframe>' +
        '<script src="https://cdn.example.com/resizer.js"></script>',
      'https://example.com/poster/?a=1&b=2'
    ],
    [
      "<IFRAME\n  title='game'\n  src='https://games.example.com/play'></IFRAME>",
      'https://games.example.com/play'
    ],
    ['https://example.com/page', 'https://example.com/page'],
    // data-src isn't the frame's source
    [
      '<iframe data-src="https://a.example.com"></iframe>',
      '<iframe data-src="https://a.example.com"></iframe>'
    ]
  ]

  for (const [pasted, expected] of cases) {
    expect(getPastedEmbedUrl(pasted), pasted).toBe(expected)
  }
})

test('switching a widget on keeps the ending’s other settings', async () => {
  const dispatch = await mount({ redirectOnCompletion: true, redirectUrl: 'https://example.com' })

  await act(async () => switchFor('form.builder.settings.embedHtml').click())

  expect(savedProperties(dispatch)).toEqual({
    redirectOnCompletion: true,
    redirectUrl: 'https://example.com',
    enableEmbedHtml: true
  })
})

test('the widget fits its content until a fixed height is chosen', async () => {
  const widget = { enableEmbedHtml: true, embedHtml: '<p>hi</p>' }

  let dispatch = await mount(widget)
  expect(container.querySelector('[role="slider"]')).toBeNull()

  await act(async () => switchFor('form.builder.settings.embedFitContent').click())
  expect(savedProperties(dispatch)).toEqual({ ...widget, embedHtmlHeight: 400 })

  dispatch = await mount({ ...widget, embedHtmlHeight: 640 })
  expect(container.textContent).toContain('640px')

  await act(async () => switchFor('form.builder.settings.embedFitContent').click())
  expect(savedProperties(dispatch)).toEqual({ ...widget, embedHtmlHeight: undefined })
})

test("the builder loads an ending's embeds only when asked", async () => {
  const field = {
    id: 'end',
    kind: FieldKindEnum.THANK_YOU,
    title: 'Thanks',
    properties: { enableEmbedHtml: true, embedHtml: '<script>track()</script>' }
  }

  await act(async () =>
    root.render(
      <StoreContext.Provider value={{ state: { fields: [field] } as any, dispatch: vi.fn() }}>
        <CanvasThankYou field={field as any} locale="en" />
      </StoreContext.Provider>
    )
  )
  expect(container.querySelector('iframe')).toBeNull()

  const load = Array.from(container.querySelectorAll('button')).find(
    button => button.textContent === i18n.t('form.builder.settings.embedLoadPreview')
  )!
  await act(async () => load.click())

  expect(container.querySelector('iframe')?.getAttribute('srcdoc')).toContain(
    '<script>track()</script>'
  )
})
