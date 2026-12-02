// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { EndingEmbeds } from '../src/blocks/EndingEmbeds'

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

async function mount(properties: Record<string, any>) {
  await act(async () =>
    root.render(
      <EndingEmbeds
        field={{ id: 'end', kind: FieldKindEnum.THANK_YOU, properties }}
        title="Embedded content"
      />
    )
  )

  return Array.from(container.querySelectorAll('iframe'))
}

const sandboxOf = (frame: HTMLIFrameElement) => frame.getAttribute('sandbox')!.split(' ')

async function postHeight(source: Window | null, height: unknown) {
  await act(async () => {
    window.dispatchEvent(
      new MessageEvent('message', { source, data: { type: 'heyform:embed-height', height } })
    )
  })
}

test('a website shows at the chosen height and keeps its own origin', async () => {
  const [frame] = await mount({
    enableEmbedUrl: true,
    embedUrl: 'example.com/game',
    embedUrlHeight: 640
  })

  expect(frame.getAttribute('src')).toBe('https://example.com/game')
  expect(frame.style.height).toBe('640px')
  expect(sandboxOf(frame)).toContain('allow-same-origin')
})

test("an embed can't use the camera, microphone or browser dialogs", async () => {
  const frames = await mount({
    enableEmbedUrl: true,
    embedUrl: 'https://example.com/selfie',
    enableEmbedHtml: true,
    embedHtml: '<iframe src="https://example.com/selfie" allow="camera *"></iframe>'
  })

  for (const frame of frames) {
    expect(frame.getAttribute('allow')).not.toMatch(/camera|microphone|clipboard/)
    expect(sandboxOf(frame)).not.toContain('allow-modals')
    expect(sandboxOf(frame)).not.toContain('allow-top-navigation')
  }
})

test("a website on the form's own origin can't reach the respondent's session", async () => {
  const [frame] = await mount({
    enableEmbedUrl: true,
    embedUrl: `${window.location.origin}/dashboard`
  })

  expect(frame.getAttribute('src')).toBe(`${window.location.origin}/dashboard`)
  expect(sandboxOf(frame)).not.toContain('allow-same-origin')
})

test('a script or data URL shows nothing', async () => {
  for (const embedUrl of [
    'javascript:alert(document.cookie)',
    ' JavaScript:alert(1)',
    'data:text/html,<script>alert(1)</script>'
  ]) {
    expect(await mount({ enableEmbedUrl: true, embedUrl })).toHaveLength(0)
  }
})

test('widget code runs without the form origin and grows to fit its content', async () => {
  const [frame] = await mount({
    enableEmbedHtml: true,
    embedHtml: '<canvas id="game"></canvas><script>start()</script>'
  })

  expect(frame.getAttribute('srcdoc')).toContain(
    '<canvas id="game"></canvas><script>start()</script>'
  )
  expect(sandboxOf(frame)).toContain('allow-scripts')
  expect(sandboxOf(frame)).not.toContain('allow-same-origin')

  await postHeight(frame.contentWindow, 512.4)
  expect(frame.style.height).toBe('513px')

  // Another frame on the page posting the same message doesn't resize this one
  await postHeight(window, 50)
  expect(frame.style.height).toBe('513px')

  // A widget can't make the ending taller than the cap
  await postHeight(frame.contentWindow, 999_999)
  expect(frame.style.height).toBe('2000px')
})

test('widget code with a fixed height ignores its content height', async () => {
  const [frame] = await mount({
    enableEmbedHtml: true,
    embedHtml: '<p>hi</p>',
    embedHtmlHeight: 300
  })

  expect(frame.getAttribute('srcdoc')).not.toContain('heyform:embed-height')

  await postHeight(frame.contentWindow, 900)
  expect(frame.style.height).toBe('300px')
})

test('saved values of the wrong type show nothing instead of breaking the ending', async () => {
  expect(
    await mount({
      enableEmbedUrl: true,
      embedUrl: ['x'],
      enableEmbedHtml: true,
      embedHtml: { a: 1 }
    })
  ).toHaveLength(0)
})

test('both widgets show together, and nothing shows while they are switched off', async () => {
  const both = {
    embedUrl: 'https://example.com',
    embedHtml: '<p>hi</p>'
  }

  expect(await mount(both)).toHaveLength(0)
  expect(await mount({ ...both, enableEmbedUrl: true, enableEmbedHtml: true })).toHaveLength(2)
})
