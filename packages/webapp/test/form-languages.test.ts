import { expect, test } from 'vitest'

import {
  getFormLanguage,
  getRequestedLanguage
} from '../src/pages/form/Render/utils/brower-language'

import { locales } from '../../form-renderer/src/locales'
import { FORM_LANGUAGE_OPTIONS, LOCALE_OPTIONS } from '../src/consts/locale'
import en from '../src/locales/en.json'

test('forms can use every language the renderer has, the dashboard only its own', () => {
  const formLanguages = FORM_LANGUAGE_OPTIONS.map(l => l.value)

  expect(formLanguages).toEqual(expect.arrayContaining(['cs', 'id', 'tr']))
  expect(LOCALE_OPTIONS.map(l => l.value)).not.toContain('id')
  // Every form language has text in the renderer, and a name in the dashboard
  for (const option of FORM_LANGUAGE_OPTIONS) {
    expect(Object.keys(locales)).toContain(option.value)
    const [, code] = option.translated.split('.')
    expect((en as any).languages[code]?.translated).toBeTruthy()
  }
})

test('an Indonesian form is shown in Indonesian, and ?lang=id picks it', () => {
  Object.defineProperty(globalThis, 'window', {
    value: { navigator: { language: 'en-US' } },
    configurable: true
  })

  expect(getFormLanguage(Object.keys(locales), 'id')).toBe('id')
  expect(getRequestedLanguage('id', 'en', ['id'])).toBe('id')
  expect(getRequestedLanguage('id-ID', 'en', ['id'])).toBe('id')
})

test('the dashboard picks one of its own languages for the browser, never a form-only one', async () => {
  const { getDashboardLanguage } = await import('../src/i18n')

  expect(getDashboardLanguage('fr-FR')).toBe('fr')
  expect(getDashboardLanguage('pt-BR')).toBe('pt-br')
  expect(getDashboardLanguage('id-ID')).toBe('en')
  expect(getDashboardLanguage('cs')).toBe('en')
  expect(getDashboardLanguage('tr-TR')).toBe('en')
  // British English is a form language; the dashboard shows its English for it
  expect(getDashboardLanguage('en-GB')).toBe('en')
})

test('English (UK) is a form language of its own, beside English (US)', () => {
  const english = FORM_LANGUAGE_OPTIONS.filter(l => l.value.startsWith('en'))

  expect(
    english.map(l => [l.value, (en as any).languages[l.translated.split('.')[1]].translated])
  ).toEqual([
    ['en', 'English (US)'],
    ['en-gb', 'English (UK)']
  ])
  // The dashboard itself stays in plain English
  expect(LOCALE_OPTIONS.find(l => l.value === 'en')?.translated).toBe('languages.en.translated')
  expect(Object.keys(locales)).toContain('en-gb')

  Object.defineProperty(globalThis, 'window', {
    value: { navigator: { language: 'en-US' } },
    configurable: true
  })
  expect(getRequestedLanguage('en-GB', 'en', ['en-gb'])).toBe('en-gb')
  expect(getRequestedLanguage('en-US', 'en', ['en-gb'])).toBe('en')
  expect(getRequestedLanguage('en-AU', 'en', ['en-gb'])).toBe('en')
  expect(getFormLanguage(Object.keys(locales), 'en-gb')).toBe('en-gb')
})
