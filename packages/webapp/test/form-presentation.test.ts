import { FieldKindEnum, FormModel } from '@heyform-inc/shared-types-enums'
import * as assert from 'assert'
import { test, vi } from 'vitest'

import {
  getFormLanguage,
  getInitialFormLanguage,
  getLinkedFormLanguage,
  getRequestedLanguage,
  replaceFormLanguageInURL
} from '../src/pages/form/Render/utils/brower-language'
import { setFormMetadata } from '../src/pages/form/Render/utils/metadata'
import { getPaymentField, isStripeEnabled } from '../src/pages/form/Render/utils/payment'

import { locales } from '../../form-renderer/src/locales'
import { PUBLIC_FORM_GQL } from '../src/consts/gql'

test('Stripe loading and payment confirmation find a payment inside a group', () => {
  const payment = { id: 'pay', title: 'Pay', kind: FieldKindEnum.PAYMENT }
  const form = {
    fields: [{ id: 'group', kind: FieldKindEnum.GROUP, properties: { fields: [payment] } }]
  } as FormModel

  assert.strictEqual(getPaymentField(form), payment)
  assert.strictEqual(isStripeEnabled({ ...form, stripe: { accountId: 'acct_1' } }), true)
  assert.strictEqual(isStripeEnabled(form), false)
})

test('?lang= picks the primary language or a translation, and ignores the rest', () => {
  const translations = ['fr', 'pt-br', 'zh-cn', 'zh-tw']

  assert.strictEqual(getRequestedLanguage('fr', 'en', translations), 'fr')
  assert.strictEqual(getRequestedLanguage(' FR ', 'en', translations), 'fr')
  assert.strictEqual(getRequestedLanguage('pt_BR', 'en', translations), 'pt-br')
  assert.strictEqual(getRequestedLanguage('en', 'en', translations), 'en')
  // A region the form doesn't have falls back to the base language, and the reverse
  assert.strictEqual(getRequestedLanguage('fr-CA', 'en', translations), 'fr')
  assert.strictEqual(getRequestedLanguage('en-US', 'en', translations), 'en')
  assert.strictEqual(getRequestedLanguage('pt', 'en', translations), 'pt-br')
  assert.strictEqual(getRequestedLanguage('zh', 'en', translations), 'zh-cn')
  assert.strictEqual(getRequestedLanguage('zh-TW', 'en', translations), 'zh-tw')
  // Languages the form isn't translated into, even ones the renderer knows, are ignored
  assert.strictEqual(getRequestedLanguage('de', 'en', translations), undefined)
  assert.strictEqual(getRequestedLanguage('id', 'en', translations), undefined)
  assert.strictEqual(getRequestedLanguage('', 'en', translations), undefined)
  assert.strictEqual(getRequestedLanguage(undefined, 'en', translations), undefined)
  assert.strictEqual(getRequestedLanguage({ x: 'fr' }, 'en', translations), undefined)
  // A repeated parameter uses its first value
  assert.strictEqual(getRequestedLanguage(['fr', 'de'], 'en', translations), 'fr')
  // Without translations only the primary language matches
  assert.strictEqual(getRequestedLanguage('fr', 'en'), undefined)
  assert.strictEqual(getRequestedLanguage('en-GB', 'en'), 'en')
  assert.strictEqual(getRequestedLanguage('fr', undefined, ['fr']), 'fr')
  // Chinese script and region tags map to Simplified or Traditional
  for (const code of ['zh-Hans', 'zh-Hans-CN', 'zh-Hans-HK', 'zh-SG']) {
    assert.strictEqual(getRequestedLanguage(code, 'en', translations), 'zh-cn')
  }
  for (const code of ['zh-Hant', 'zh-Hant-TW', 'zh-HK', 'zh-MO']) {
    assert.strictEqual(getRequestedLanguage(code, 'en', translations), 'zh-tw')
  }
  assert.strictEqual(getRequestedLanguage('zh-HK', 'en', ['zh-cn']), undefined)
})

test('?lang= wins, then the first browser language the form has, then the source', () => {
  const settings = { locale: 'en', languages: ['fr', 'de'] }
  assert.strictEqual(getInitialFormLanguage(settings, undefined, []), 'en')
  assert.strictEqual(getInitialFormLanguage(settings, undefined, ['fr-FR', 'en']), 'fr')
  assert.strictEqual(getInitialFormLanguage(settings, undefined, ['ja', 'de-CH', 'fr']), 'de')
  assert.strictEqual(getInitialFormLanguage(settings, undefined, ['ja']), 'en')
  assert.strictEqual(getInitialFormLanguage(settings, 'en-US', ['fr']), 'en')
  assert.strictEqual(getInitialFormLanguage(settings, 'de', ['fr']), 'de')
  assert.strictEqual(getInitialFormLanguage(settings, 'ja', ['fr']), 'fr')
  assert.strictEqual(getInitialFormLanguage({ locale: 'de' }, undefined, ['fr']), 'de')
  assert.strictEqual(getInitialFormLanguage(undefined, undefined, []), 'en')
  // English (UK) is its own language, and other English variants use the US one
  const english = { locale: 'en', languages: ['en-gb'] }
  assert.strictEqual(getInitialFormLanguage(english, undefined, ['en-GB']), 'en-gb')
  assert.strictEqual(getInitialFormLanguage(english, undefined, ['en-AU']), 'en')
  const withEnglish = { sourceLanguage: 'zh-cn', locale: 'en', languages: ['en'] }
  assert.strictEqual(getInitialFormLanguage(withEnglish, undefined, []), 'zh-cn')
  assert.strictEqual(getInitialFormLanguage(withEnglish, undefined, ['zh-CN', 'en']), 'zh-cn')
  assert.strictEqual(getInitialFormLanguage(withEnglish, undefined, ['en-US']), 'en')
  assert.strictEqual(getInitialFormLanguage(withEnglish, 'en-US', ['zh']), 'en')
})

test('a picked or linked language stays in the URL, even when it is the browser language', () => {
  const location = new URL('https://example.com/form/Hfwghi1k?ref=email&lang=FR#question')
  const state = { id: 'form' }
  const replaceState = vi.fn((_state, _title, url: URL) => {
    location.href = url.href
  })
  vi.stubGlobal('window', { location, history: { state, replaceState } })
  try {
    const settings = { sourceLanguage: 'zh-cn', languages: ['en', 'fr'] }
    assert.strictEqual(getInitialFormLanguage(settings, undefined, ['fr-FR']), 'fr')
    // A French browser opening a French link keeps it, so the link can be shared as it is
    replaceFormLanguageInURL(getLinkedFormLanguage(settings, 'FR'))
    assert.strictEqual(location.search, '?ref=email&lang=fr')
    replaceFormLanguageInURL('zh-cn')
    assert.strictEqual(location.search, '?ref=email&lang=zh-cn')
    // A language the form doesn't have is removed
    replaceFormLanguageInURL(getLinkedFormLanguage(settings, 'de'))
    assert.strictEqual(location.href, 'https://example.com/form/Hfwghi1k?ref=email#question')
    assert.strictEqual(replaceState.mock.lastCall?.[0], state)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('a form saved without a language list still opens', () => {
  const settings = { locale: 'en', languages: null } as any
  assert.strictEqual(getInitialFormLanguage(settings, 'fr', ['en-US']), 'en')
  assert.strictEqual(getLinkedFormLanguage(settings, 'en'), 'en')
})

test('form language, branding query and metadata restoration', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  try {
    const languages = Object.keys(locales)
    Object.defineProperty(globalThis, 'window', {
      value: { navigator: { language: 'en-US' } },
      configurable: true
    })
    for (const locale of languages) {
      assert.strictEqual(getFormLanguage(languages, locale), locale)
    }
    assert.strictEqual(getFormLanguage(languages, 'PT_BR'), 'pt-br')
    assert.strictEqual(getFormLanguage(languages), 'en')
    assert.strictEqual(getFormLanguage(languages, 'unsupported'), 'en')
    Object.defineProperty(window.navigator, 'language', { value: 'it-IT' })
    assert.strictEqual(getFormLanguage(languages), 'it')
    assert.strictEqual(getFormLanguage(languages, 'en'), 'en')

    const operation = PUBLIC_FORM_GQL.definitions[0] as any
    const selection = operation.selectionSet.selections[0].selectionSet.selections
    const theme = selection.find((field: any) => field.name.value === 'themeSettings')
    assert.deepStrictEqual(
      theme.selectionSet.selections.map((field: any) => field.name.value).sort(),
      ['favicon', 'logo', 'theme']
    )

    class Link {
      rel = ''
      href = ''
      removeAttribute(name: string) {
        if (name === 'rel') this.rel = ''
      }
      remove() {
        links.splice(links.indexOf(this), 1)
      }
    }
    const defaultIcon = Object.assign(new Link(), { rel: 'shortcut icon', href: '/favicon.ico' })
    const maskIcon = Object.assign(new Link(), { rel: 'mask-icon', href: '/favicon.svg' })
    const links = [defaultIcon, maskIcon]
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        title: 'HeyForm',
        createElement: () => new Link(),
        head: {
          querySelectorAll: () => links.filter(link => link.rel.includes('icon')),
          appendChild: (link: Link) => links.push(link)
        }
      }
    })
    const cleanup = setFormMetadata('Customer survey', 'https://example.com/icon.png')
    assert.strictEqual(document.title, 'Customer survey')
    assert.strictEqual(
      links.find(link => link.rel === 'icon')?.href,
      'https://example.com/icon.png'
    )
    assert.strictEqual(defaultIcon.rel, '')
    cleanup()
    assert.strictEqual(document.title, 'HeyForm')
    assert.deepStrictEqual(links, [defaultIcon, maskIcon])
    assert.strictEqual(defaultIcon.rel, 'shortcut icon')
    assert.strictEqual(maskIcon.rel, 'mask-icon')
    for (const favicon of [null, undefined, 'javascript:alert(1)']) {
      const restore = setFormMetadata('Another form', favicon)
      assert.strictEqual(links.length, 2)
      assert.strictEqual(defaultIcon.rel, 'shortcut icon')
      restore()
    }
  } finally {
    for (const [name, descriptor] of [
      ['window', previousWindow],
      ['document', previousDocument]
    ] as const) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
})
