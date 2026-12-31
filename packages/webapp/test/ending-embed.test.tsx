// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://forms.example.test/"}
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
  return container.querySelector<HTMLElement>(`[role="switch"][aria-label="${i18n.t(label)}"]`)!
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
    [
      `<iframe title="Example src='https://one.test'" src="https://two.test"></iframe>`,
      'https://two.test'
    ],
    // A > inside a quoted value doesn't end the tag
    [`<iframe title="a > b" src="https://three.test"></iframe>`, 'https://three.test'],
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

test('switching it on keeps the ending’s other settings', async () => {
  const dispatch = await mount({ redirectOnCompletion: true, redirectUrl: 'https://example.com' })

  await act(async () => switchFor('form.builder.settings.embedUrl').click())

  expect(savedProperties(dispatch)).toEqual({
    redirectOnCompletion: true,
    redirectUrl: 'https://example.com',
    enableEmbedUrl: true
  })
})

test('the canvas loads a website only when asked, and asks again when its URL changes', async () => {
  async function show(embedUrl: string) {
    const properties = { enableEmbedUrl: true, embedUrl }
    const field = { id: 'end', kind: FieldKindEnum.THANK_YOU, title: 'Thanks', properties }

    await act(async () =>
      root.render(
        <StoreContext.Provider value={{ state: { fields: [field] } as any, dispatch: vi.fn() }}>
          <CanvasThankYou field={field as any} locale="en" />
        </StoreContext.Provider>
      )
    )
  }

  const loadButton = () =>
    Array.from(container.querySelectorAll('button')).find(
      button => button.textContent === i18n.t('form.builder.settings.embedLoadPreview')
    )

  await show('https://example.com/game')
  expect(container.querySelector('iframe')).toBeNull()

  await act(async () => loadButton()!.click())
  expect(container.querySelector('iframe')?.getAttribute('src')).toBe('https://example.com/game')

  await show('https://example.com/game2')
  expect(container.querySelector('iframe')).toBeNull()

  // Nothing to load until the URL is one the form would show
  await show(`${window.location.origin}/dashboard`)
  expect(loadButton()).toBeUndefined()

  await show('javascript:alert(1)')
  expect(loadButton()).toBeUndefined()
})
