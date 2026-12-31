// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://forms.example.test/"}
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { EndingEmbed } from '../src/blocks/EndingEmbed'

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
      <EndingEmbed
        field={{ id: 'end', kind: FieldKindEnum.THANK_YOU, properties }}
        title="Embedded content"
      />
    )
  )

  return container.querySelector('iframe')
}

const sandboxOf = (frame: HTMLIFrameElement | null) => frame!.getAttribute('sandbox')!.split(' ')

test('a website shows at the chosen height and keeps its own origin', async () => {
  const frame = await mount({
    enableEmbedUrl: true,
    embedUrl: 'example.com/game',
    embedUrlHeight: 640
  })

  expect(frame!.getAttribute('src')).toBe('https://example.com/game')
  expect(frame!.style.height).toBe('640px')
  expect(sandboxOf(frame)).toContain('allow-same-origin')
})

test("a website can't use the camera or microphone, open browser dialogs or replace the form", async () => {
  const frame = await mount({ enableEmbedUrl: true, embedUrl: 'https://example.com/selfie' })

  expect(frame!.getAttribute('allow')).not.toMatch(/camera|microphone|clipboard/)
  expect(sandboxOf(frame)).not.toContain('allow-modals')
  expect(sandboxOf(frame).join(' ')).not.toContain('allow-top-navigation')
})

test.each([window.location.origin, `http://${window.location.hostname}.:8443`])(
  'does not frame the form host at %s',
  async origin => {
    expect(await mount({ enableEmbedUrl: true, embedUrl: `${origin}/dashboard` })).toBeNull()
  }
)

test('nothing shows while it is switched off, or for a script URL or a wrong type', async () => {
  expect(await mount({ embedUrl: 'https://example.com' })).toBeNull()
  expect(await mount({ enableEmbedUrl: true, embedUrl: 'javascript:alert(1)' })).toBeNull()
  expect(await mount({ enableEmbedUrl: true, embedUrl: ['https://example.com'] })).toBeNull()
})
