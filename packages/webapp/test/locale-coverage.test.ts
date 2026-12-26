import { expect, test } from 'vitest'

import { TEMPLATE_CATEGORIES } from '../src/consts/form'
import { LOCALE_OPTIONS, TEMPLATE_TITLE_LANGUAGES } from '../src/consts/locale'
import en from '../src/locales/en.json'

const messages = import.meta.glob('../src/locales/*.{json,ts}', { eager: true, import: 'default' })
const titles = import.meta.glob<Record<string, string>>('../src/locales/templates/*.json', {
  eager: true,
  import: 'default'
})

function flatten(value: unknown, path = '', result: Record<string, string> = {}) {
  if (typeof value === 'string') {
    result[path] = value
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, path ? `${path}.${key}` : key, result)
    }
  }
  return result
}

function placeholders(key: string, text: string) {
  // A singular can mean 21 in Russian or express one without a numeral in Arabic.
  return (text.match(/{{[^}]+}}|\$t\([^)]+\)/g) ?? [])
    .filter(token => !key.endsWith('_one') || token !== '{{count}}')
    .sort()
}

const english = flatten(en)
test('the template catalog categories match the dashboard translations in order', () => {
  expect(en.form.template.categories).toEqual(TEMPLATE_CATEGORIES)
})

test.each(LOCALE_OPTIONS)('$value covers all dashboard strings and plurals', ({ value }) => {
  const translated = flatten(
    messages[`../src/locales/${value}.json`] || messages[`../src/locales/${value}.ts`]
  )
  const { pluralCategories } = new Intl.PluralRules(value).resolvedOptions()
  for (const [key, source] of Object.entries(english)) {
    expect(translated[key]?.trim(), key).toBeTruthy()
    expect(placeholders(key, translated[key]), key).toEqual(placeholders(key, source))
    if (key.endsWith('_other')) {
      for (const category of pluralCategories) {
        const variant = key.replace(/other$/, category)
        expect(translated[variant]?.trim(), variant).toBeTruthy()
      }
    }
  }
})

const knownTemplates = [...new Set(Object.values(titles).flatMap(Object.keys))].sort()

test.each(LOCALE_OPTIONS.filter(l => l.value !== 'en'))(
  '$value has a title for every known template',
  ({ value }) => {
    const names =
      titles[`../src/locales/templates/${TEMPLATE_TITLE_LANGUAGES[value] || value}.json`]
    expect(Object.keys(names).sort()).toEqual(knownTemplates)
    for (const [name, translation] of Object.entries(names)) {
      expect(translation.trim(), name).toBeTruthy()
    }
  }
)
