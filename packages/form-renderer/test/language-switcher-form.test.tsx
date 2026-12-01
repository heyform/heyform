// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { FormRenderer } from '../src/Renderer'
import { initI18n } from '../src/i18n'

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, { heyform: { device: { mobile: false } } })
  initI18n()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

const settings = { locale: 'en', languages: ['fr'], enableLanguageSwitcher: true }
const question = (required: boolean) => ({
  id: 'name',
  kind: FieldKindEnum.SHORT_TEXT,
  title: ['Your name'],
  validations: { required }
})

async function mount(fields: any[]) {
  const onSubmit = vi.fn(async () => {})

  await act(async () =>
    root.render(
      <FormRenderer
        locale="en"
        form={{
          id: 'switcher-form',
          fields,
          settings,
          translations: {
            fr: { name: { title: ['Votre nom'] }, welcome: { title: ['Bienvenue'] } }
          }
        }}
        onSubmit={onSubmit}
      />
    )
  )

  return onSubmit
}

async function pick(locale: string) {
  const select = container.querySelector<HTMLSelectElement>('.heyform-language-switcher select')!

  await act(async () => {
    select.value = locale
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

test('the language menu sits on the left of the footer, not in the header', async () => {
  await mount([question(false)])

  expect(container.querySelector('.heyform-footer-left .heyform-language-switcher')).not.toBeNull()
  expect(container.querySelector('.heyform-header .heyform-language-switcher')).toBeNull()
  expect(container.querySelector('.heyform-footer')?.classList).toContain(
    'heyform-footer-with-language'
  )
})

test('pressing Enter on the language menu does not submit the form', async () => {
  const onSubmit = await mount([question(false)])
  const select = container.querySelector<HTMLSelectElement>('.heyform-language-switcher select')!

  await act(async () => {
    select.focus()
    select.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })

  expect(onSubmit).not.toHaveBeenCalled()
})

test('the welcome screen offers the language menu in its footer', async () => {
  await mount([{ id: 'welcome', kind: FieldKindEnum.WELCOME, title: ['Welcome'] }, question(false)])

  expect(container.textContent).toContain('Welcome')
  expect(
    container.querySelector(
      '.heyform-welcome-footer .heyform-footer-left .heyform-language-switcher'
    )
  ).not.toBeNull()
  expect(container.querySelector('.heyform-welcome-footer')?.classList).toContain(
    'heyform-footer-with-language'
  )
  await pick('fr')
  expect(container.textContent).toContain('Bienvenue')
})

test('an error on screen follows a language switch', async () => {
  await mount([question(true)])
  await act(async () =>
    container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
  )
  expect(container.querySelector('.heyform-validation-error')?.textContent).toBe(
    'This field is required'
  )

  await pick('fr')

  expect(container.querySelector('.heyform-validation-error')?.textContent).toBe(
    'Ce champ est requis'
  )
})

test('with the switcher off, the footers have no menu and keep their layout', async () => {
  const onSubmit = vi.fn(async () => {})

  await act(async () =>
    root.render(
      <FormRenderer
        locale="en"
        form={{
          id: 'no-switcher-form',
          fields: [
            { id: 'welcome', kind: FieldKindEnum.WELCOME, title: ['Welcome'] },
            question(false)
          ],
          settings: { locale: 'en', languages: ['fr'] }
        }}
        onSubmit={onSubmit}
      />
    )
  )

  expect(container.querySelector('.heyform-language-switcher')).toBeNull()
  expect(container.querySelector('.heyform-footer-with-language')).toBeNull()
})
