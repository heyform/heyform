// @vitest-environment jsdom
import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import * as Tooltip from '@radix-ui/react-tooltip'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { MultipleChoice } from '../src/blocks/MultipleChoice'
import { initI18n } from '../src/i18n'
import { type IState, StoreContext, StoreReducer } from '../src/store'

// What an author, a translator, the API or a link to the form (through a hidden field shown in a
// title) could put into a form's HTML, trying to run code in a respondent's browser
const PAYLOADS = [
  '<a href="javascript:alert(1)">x</a>',
  '<a href="JaVaScRiPt:alert(1)">x</a>',
  '<a href=" javascript:alert(1)">x</a>',
  '<a href="\u0001javascript:alert(1)">x</a>',
  '<a href="java\tscript:alert(1)">x</a>',
  '<a href="java\nscript:alert(1)">x</a>',
  '<a href="javascript&colon;alert(1)">x</a>',
  '<a href="&#106;avascript:alert(1)">x</a>',
  '<a href="&#x6A;avascript:alert(1)">x</a>',
  '<a href="&#x6A&#x61&#x76&#x61&#x73&#x63&#x72&#x69&#x70&#x74&#x3A;alert(1)">x</a>',
  '<a href="jav&#x09;ascript:alert(1)">x</a>',
  '<a href="java&amp;script:alert(1)">x</a>',
  "<a href='javascript:alert(1)'>x</a>",
  '<a href=javascript:alert(1)>x</a>',
  '<a/href="javascript:alert(1)">x</a>',
  '<a HREF = "javascript:alert(1)">x</a>',
  '<a href="https://a.co" href="javascript:alert(1)">x</a>',
  '<a href="javascript:alert(1)" href="https://a.co">x</a>',
  '<a href="vbscript:msgbox(1)">x</a>',
  '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>',
  '<a href="file:///etc/passwd">x</a>',
  '<a href="blob:https://a.co/1">x</a>',
  '<a href="x-custom-app://run">x</a>',
  '<a href="https://a.co" onclick="alert(1)">x</a>',
  '<a href="https://a.co" onmouseover=alert(1)>x</a>',
  '<a href="https://a.co"" onmouseover="alert(1)">x</a>',
  '<a href="https://a.co&quot; onmouseover=&quot;alert(1)">x</a>',
  '<a href="https://a.co" style="position:fixed;inset:0">x</a>',
  '<a href="https://a.co" target="_self">x</a>',
  '<b><a href="javascript:alert(1)"><i>x</i></a></b>',
  '<a href="https://a.co"><a href="javascript:alert(1)">x</a></a>',
  '<img src=x onerror=alert(1)>',
  '<svg onload=alert(1)><a href="javascript:alert(1)">x</a></svg>',
  '<script>alert(1)</script>',
  '<iframe src="javascript:alert(1)"></iframe>',
  '<object data="javascript:alert(1)"></object>',
  '<embed src="javascript:alert(1)">',
  '<form action="javascript:alert(1)"><button>x</button></form>',
  '<style>*{background:url(javascript:alert(1))}</style>',
  '<base href="javascript:alert(1)//">',
  '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">',
  '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
  '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
  '<span class="mention" data-mention="x" onclick="alert(1)">x</span>',
  '<span contenteditable="true" id="heyform">x</span>',
  '<details open ontoggle=alert(1)>x</details>',
  '<a href="javascript:alert(1)"'
]

// Only these leave a link that respondents can follow
const SAFE_PROTOCOLS = ['http:', 'https:', 'mailto:', 'tel:']
const UNSAFE_ELEMENTS =
  'script, iframe, object, embed, img, svg, math, style, link, meta, base, form, input, button, details, video, audio, source'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  ;(window as any).heyform = { device: { mobile: false } }
  initI18n()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

async function render(payload: string) {
  const field: FormField = {
    id: 'q',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title: `${payload} <span data-hiddenfield="h">Hidden placeholder</span>`,
    description: payload,
    properties: {
      choices: [{ id: 'a', label: 'x', labelHTML: `${payload} <a href="https://a.co">ok</a>` }]
    }
  }
  const initial = {
    fields: [field],
    values: {},
    scrollIndex: 0,
    isStarted: true,
    settings: {},
    parameters: [],
    // A link to the form sets a hidden field that the title shows
    query: { h: payload },
    variables: {}
  } as unknown as IState

  function App() {
    const [state, dispatch] = useReducer(StoreReducer, initial)

    return (
      <Tooltip.Provider>
        <StoreContext.Provider value={{ state, dispatch }}>
          <MultipleChoice field={field as any} />
        </StoreContext.Provider>
      </Tooltip.Provider>
    )
  }

  await act(async () => root.render(<App />))
}

for (const payload of PAYLOADS) {
  test(`nothing can run: ${JSON.stringify(payload)}`, async () => {
    await render(payload)

    // The title, description and option label: the HTML that comes from the form
    const content = Array.from(
      container.querySelectorAll(
        '.heyform-block-title, .heyform-block-description, .heyform-radio-label > span'
      )
    )
    // The hidden field took the link's value
    expect(container.querySelector('.heyform-block-title')?.textContent ?? '').not.toContain(
      'Hidden placeholder'
    )

    const elements = content.flatMap(element => Array.from(element.querySelectorAll('*')))
    const links = content.flatMap(element => Array.from(element.querySelectorAll('a')))

    expect(elements.filter(element => element.matches(UNSAFE_ELEMENTS))).toEqual([])

    for (const element of elements) {
      for (const { name } of Array.from(element.attributes)) {
        expect(name).not.toMatch(/^(on|style$|srcdoc$|formaction$|id$)/i)
      }
    }

    for (const link of links) {
      const href = link.getAttribute('href')

      // A link without an address, or with one that isn't a URL, goes nowhere
      if (href === null || !URL.canParse(href, location.href)) {
        continue
      }

      expect(SAFE_PROTOCOLS).toContain(new URL(href, location.href).protocol)
      expect(link.target).toBe('_blank')
      expect(link.rel).toBe('noopener noreferrer')
    }
  })
}

test('a link to the form shows its hidden field as text, never as HTML', async () => {
  await render('<a href="https://phishing.example">Claim your prize</a>')

  const title = container.querySelector('.heyform-block-title')!
  // The title's own copy of the payload is a link; the hidden field's copy is only text
  expect(title.querySelectorAll('a')).toHaveLength(1)
  expect(title.textContent).toContain('<a href="https://phishing.example">Claim your prize</a>')
})
