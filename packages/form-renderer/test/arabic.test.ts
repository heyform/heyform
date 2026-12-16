import { expect, test } from 'vitest'

import { initI18n } from '../src/i18n'
import { locales } from '../src/locales'
import en from '../src/locales/en'

test('the Arabic locale has every text the English one has', () => {
  const english = Object.keys(en)
  const arabic = Object.keys(locales.ar.translation)

  expect(arabic).toEqual(expect.arrayContaining(english))
  // Arabic adds the plural forms it needs on top of the English keys, and nothing else
  for (const key of arabic.filter(k => !english.includes(k))) {
    expect(key).toMatch(/_(two|few|many)$/)
  }
})

test('Arabic plurals follow the count', () => {
  const i18n = initI18n()

  expect(i18n.t('reportMeta', { lng: 'ar', count: 0 })).toBe('لا ردود بعد')
  expect(i18n.t('reportMeta', { lng: 'ar', count: 1 })).toBe('رد واحد')
  expect(i18n.t('reportMeta', { lng: 'ar', count: 2 })).toBe('ردّان')
  expect(i18n.t('reportMeta', { lng: 'ar', count: 5 })).toBe('5 ردود')
  expect(i18n.t('reportMeta', { lng: 'ar', count: 11 })).toBe('11 ردًا')
  expect(i18n.t('reportMeta', { lng: 'ar', count: 100 })).toBe('100 رد')
})

test('a form shown in Arabic uses its text, countries included', () => {
  const i18n = initI18n()

  expect(i18n.t('Next', { lng: 'ar' })).toBe('التالي')
  expect(i18n.t('Egypt', { lng: 'ar' })).toBe('مصر')
  expect(i18n.t('Choose up to {{max}} choices', { lng: 'ar', max: 3 })).toBe(
    'يمكنك اختيار ما يصل إلى 3 من الخيارات'
  )
})
