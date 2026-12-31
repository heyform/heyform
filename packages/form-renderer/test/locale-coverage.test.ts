import { expect, test } from 'vitest'

import { COUNTRIES } from '../src/consts/country'
import { initI18n } from '../src/i18n'
import { locales } from '../src/locales'
import en from '../src/locales/en'

const interpolationNames = (value: string) =>
  Array.from(value.matchAll(/{{\s*(\w+)\s*}}/g), match => match[1]).sort()

test.each(Object.keys(locales))(
  '%s has the renderer keys, interpolations, and plural forms',
  lng => {
    const messages: Record<string, string> = locales[lng].translation
    for (const [key, english] of Object.entries(en)) {
      const message = messages[key]
      expect(message, key).toBeTruthy()
      const names = interpolationNames(english)
      // Arabic expresses the singular and dual directly in the noun phrase.
      const expected =
        lng === 'ar' && /^report\w+_one$/.test(key) ? names.filter(name => name !== 'count') : names
      expect(interpolationNames(message), key).toEqual(expected)
    }

    for (const { label } of COUNTRIES) {
      expect(messages[label], label).toBeTruthy()
    }

    for (const category of new Intl.PluralRules(lng).resolvedOptions().pluralCategories) {
      expect(messages[`reportMeta_${category}`]).toBeTruthy()
      expect(messages[`reportSubmission_${category}`]).toBeTruthy()
      expect(interpolationNames(messages[`reportSubmission2_${category}`])).toContain('average')
    }
  }
)

test('Czech reports use Czech plurals and interpolate the count and average', () => {
  const i18n = initI18n()

  expect(i18n.t('reportMeta', { lng: 'cs', count: 0 })).toBe('Zatím žádné odpovědi')
  expect(i18n.t('reportMeta', { lng: 'cs', count: 1 })).toBe('1 odpověď')
  expect(i18n.t('reportSubmission', { lng: 'cs', count: 3 })).toBe('3 odpovědi')
  expect(i18n.t('reportSubmission', { lng: 'cs', count: 5 })).toBe('5 odpovědí')
  expect(i18n.t('reportSubmission2', { lng: 'cs', count: 1.5, average: '4,2' })).toBe(
    '1.5 odpovědi · průměr 4,2'
  )
})
