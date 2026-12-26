// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { FormRenderer, type FormRendererProps } from '../src/Renderer'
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

async function mount(fields: any[], props?: Partial<FormRendererProps>) {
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
        {...props}
      />
    )
  )

  return onSubmit
}

async function pick(locale: string) {
  await act(async () =>
    container.querySelector<HTMLButtonElement>('.heyform-language-switcher')!.click()
  )
  await act(async () =>
    document.querySelector<HTMLElement>(`[role="option"][id$="-${locale}"]`)!.click()
  )
}

test('German variants switch placeholders and translated content without rewriting authored text', async () => {
  const onLocaleChange = vi.fn()
  const form = {
    id: 'german-variants',
    fields: [{ ...question(true), title: ['Wie lautet Ihr Name?'] }],
    settings: { ...settings, locale: 'de', languages: ['de-x-informal'] },
    translations: { 'de-x-informal': { name: { title: ['Wie lautet dein Name?'] } } }
  }
  await mount(form.fields, { form, locale: 'de', onLocaleChange })
  expect(container.textContent).toContain('Wie lautet Ihr Name?')
  expect(container.querySelector('input')?.placeholder).toBe('Ihre Antwort gehört hierhin')
  await pick('de-x-informal')
  expect(container.textContent).toContain('Wie lautet dein Name?')
  expect(container.querySelector('input')?.placeholder).toBe('Deine Antwort gehört hierhin')
  expect(onLocaleChange).toHaveBeenLastCalledWith('de-x-informal')
  await act(async () =>
    container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
  )
  expect(container.querySelector('.heyform-validation-error')?.textContent).toBe(
    'Dieses Feld ist erforderlich'
  )
  await pick('de')
  expect(container.textContent).toContain('Wie lautet Ihr Name?')
  expect(container.querySelector('input')?.placeholder).toBe('Ihre Antwort gehört hierhin')
  expect(onLocaleChange).toHaveBeenLastCalledWith('de')
})

test('an informal renderer leaves untranslated user-written questions untouched', async () => {
  await mount([question(false)], {
    locale: 'de-x-informal',
    form: {
      id: 'authored-german',
      fields: [{ ...question(false), title: ['Ihre eigene Frage'] }],
      settings: { locale: 'de-x-informal' }
    }
  })
  expect(container.textContent).toContain('Ihre eigene Frage')
  expect(container.querySelector('input')?.placeholder).toBe('Deine Antwort gehört hierhin')
})

test.each(['de', 'de-x-informal'])('a closed %s form keeps its German locale', async locale => {
  await mount([], {
    locale,
    form: { id: 'closed-german', fields: [], settings: { locale, active: false } }
  })
  expect(container.textContent).toContain('Formular nicht verfügbar')
  expect(container.querySelector('.heyform-root')?.getAttribute('lang')).toBe(locale)
  expect(container.textContent).toContain(
    'Das Formular kann jetzt keine neuen Einreichungen mehr empfangen.'
  )
})

test('informal German payments use German for Stripe and informal wording for HeyForm', async () => {
  const elements = vi.fn(() => ({
    getElement: () => undefined,
    create: () => ({ mount: vi.fn(), on: vi.fn() })
  }))
  const stripe = vi.fn(() => ({ elements, confirmCardPayment: vi.fn() }))
  Object.assign(window, { Stripe: stripe })
  try {
    const fields = [
      {
        id: 'payment',
        kind: FieldKindEnum.PAYMENT,
        title: ['Bezahlung'],
        properties: { currency: 'EUR', price: { type: 'number' as const, value: 10 } }
      }
    ]
    await mount(fields, {
      locale: 'de-x-informal',
      stripeApiKey: 'pk_test_example',
      stripeAccountId: 'acct_example',
      form: { id: 'informal-payment', fields, settings: { locale: 'de-x-informal' } }
    })
    expect(elements).toHaveBeenCalledWith({ locale: 'de' })
    expect(container.textContent).toContain('Deine Kreditkarte wird belastet')
    expect(container.querySelector('.heyform-root')?.getAttribute('lang')).toBe('de-x-informal')
  } finally {
    delete (window as any).Stripe
  }
})

test('the language menu sits on the left of the footer, not in the header', async () => {
  await mount([question(false)])

  expect(container.querySelector('.heyform-language-switcher-name')?.textContent).toBe(
    'English (US)'
  )
  expect(container.querySelector('.heyform-footer-left .heyform-language-switcher')).not.toBeNull()
  expect(container.querySelector('.heyform-header .heyform-language-switcher')).toBeNull()
  expect(container.querySelector('.heyform-footer')?.classList).toContain(
    'heyform-footer-with-language'
  )
})

test('the keys that work the language menu never reach the form', async () => {
  const onSubmit = await mount([question(false)])
  const button = container.querySelector<HTMLButtonElement>('.heyform-language-switcher')!
  const key = (k: string) =>
    act(async () => {
      button.focus()
      button.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
    })

  await key('Enter')
  expect(button.getAttribute('aria-expanded')).toBe('true')
  await key('ArrowDown')
  await key('Enter')

  expect(onSubmit).not.toHaveBeenCalled()
  expect(container.textContent).toContain('Votre nom')
})

test('beside the language menu the badge is compact, with its words above the name', async () => {
  await mount([question(false)])

  const badge = container.querySelector('.heyform-footer .heyform-branding')!

  expect(badge.classList).toContain('heyform-branding-compact')
  expect(badge.querySelector('.heyform-branding-words')?.textContent).toBe('Powered by')
  expect(badge.querySelector('.heyform-branding-name')?.textContent).toBe('HeyForm')

  await pick('fr')
  expect(container.querySelector('.heyform-footer .heyform-branding-words')?.textContent).toBe(
    'Fabriqué avec'
  )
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
  expect(container.querySelector('.heyform-branding-compact')).toBeNull()
})

test('an explicit French source uses authored content when switching back from English', async () => {
  const form = {
    id: 'english-translation',
    fields: [question(false)],
    settings: { ...settings, sourceLanguage: 'fr', languages: ['en', 'fr'] },
    translations: {
      en: { name: { title: ['Translated name'] } },
      fr: { name: { title: ['Stale source overlay'] } }
    }
  }
  await mount(form.fields, { form, locale: 'fr' })
  expect(container.querySelector('[role="combobox"]')?.getAttribute('aria-label')).toBe('Langue')
  expect(container.textContent).toContain('Your name')
  expect(container.textContent).not.toContain('Translated name')
  await pick('en')
  expect(container.textContent).toContain('Translated name')
  expect(container.querySelector('[role="combobox"]')?.getAttribute('aria-label')).toBe('Language')
  await pick('fr')
  expect(container.textContent).toContain('Your name')
  expect(container.querySelector('[role="combobox"]')?.getAttribute('aria-label')).toBe('Langue')
})

test('legacy English selections use the translation when the configured source is French', async () => {
  const form = {
    id: 'legacy-english',
    fields: [question(false)],
    settings: { locale: 'fr', languages: ['en'] },
    translations: { en: { name: { title: ['Translated name'] } } }
  }
  await mount(form.fields, { form, locale: 'en' })
  expect(container.textContent).toContain('Translated name')
})
