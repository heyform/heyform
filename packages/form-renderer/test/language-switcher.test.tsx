// @vitest-environment jsdom
import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { getRespondentFields } from '../src/utils'

import {
  LanguageSwitcher,
  getLanguageCountry,
  getLanguageName,
  getLanguageShortCode,
  getSwitcherLanguages
} from '../src/components/LanguageSwitcher'
import { initI18n } from '../src/i18n'
import { locales } from '../src/locales'
import { type IState, StoreContext, StoreReducer } from '../src/store'
import { getBrandingWords } from '../src/views/Branding'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  initI18n()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

const formFields: FormField[] = [
  { id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: ['Your name'] },
  {
    id: 'fruit',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title: ['Fruit'],
    properties: { choices: [{ id: 'a', label: 'Apple' }] }
  }
]
const translations = {
  en: { name: { title: ['English name'] } },
  fr: {
    name: { title: ['Votre nom'] },
    fruit: { title: ['Fruit (fr)'], choices: { a: 'Pomme' } }
  }
}

function initialState(settings: IState['settings'], onLocaleChange?: (l: string) => void): IState {
  const { allFields, thankYouFields } = getRespondentFields(formFields, undefined)

  return {
    instanceId: 'test',
    formId: 'switcher-test',
    allFields,
    fields: allFields,
    thankYouFields,
    hiddenFields: [],
    translations,
    formFields,
    query: {},
    jumpFieldIds: [],
    values: { name: 'Ada' },
    variables: {},
    percentage: 0,
    questionCount: 2,
    passedFieldIds: ['name'],
    scrollIndex: 1,
    settings,
    locale: 'en',
    theme: {},
    onLocaleChange
  }
}

let latest: IState

function Harness({ state: initial }: { state: IState }) {
  const [state, dispatch] = useReducer(StoreReducer, initial)
  latest = state

  return (
    <StoreContext.Provider value={{ state, dispatch }}>
      <LanguageSwitcher />
    </StoreContext.Provider>
  )
}

test('picking a language shows the form in it and keeps the answers and the question', async () => {
  const onLocaleChange = vi.fn()

  await act(async () =>
    root.render(
      <Harness
        state={initialState(
          { locale: 'en', languages: ['en', 'fr'], enableLanguageSwitcher: true },
          onLocaleChange
        )}
      />
    )
  )

  const button = container.querySelector<HTMLButtonElement>('.heyform-language-switcher')!

  expect(button.getAttribute('role')).toBe('combobox')
  expect(button.getAttribute('aria-label')).toBe('Language')
  expect(button.getAttribute('aria-expanded')).toBe('false')
  // The pill shows the language picked, with its flag from flag-icons
  expect(button.querySelector('.fi-us')).not.toBeNull()
  expect(button.querySelector('.heyform-language-switcher-name')?.textContent).toBe('English (US)')

  await act(async () => button.click())

  const options = [...document.querySelectorAll('[role="option"]')]

  expect(button.getAttribute('aria-expanded')).toBe('true')
  expect(options.map(o => o.textContent)).toEqual(['English (US)', 'Français'])
  expect(options.map(o => o.querySelector('.fi')?.className)).toEqual([
    expect.stringContaining('fi-us'),
    expect.stringContaining('fi-fr')
  ])
  expect(options[0].getAttribute('aria-selected')).toBe('true')

  await act(async () => (options[1] as HTMLElement).click())

  expect(latest.locale).toBe('fr')
  expect(latest.fields.map(f => f.title)).toEqual(['Votre nom', 'Fruit (fr)'])
  expect(latest.fields[1].properties?.choices?.[0].label).toBe('Pomme')
  expect(latest.values).toEqual({ name: 'Ada' })
  expect(latest.scrollIndex).toBe(1)
  expect(latest.passedFieldIds).toEqual(['name'])
  expect(onLocaleChange).toHaveBeenCalledWith('fr')
  // The switcher's own label follows the language
  expect(button.getAttribute('aria-label')).toBe('Langue')
  expect(button.getAttribute('aria-expanded')).toBe('false')

  // And back again, with the keyboard: the list opens on the language picked
  const key = (k: string) =>
    act(async () => {
      button.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
    })

  await key('ArrowDown')
  expect(button.getAttribute('aria-expanded')).toBe('true')
  expect(button.getAttribute('aria-activedescendant')).toMatch(/-fr$/)
  await key('ArrowUp')
  expect(button.getAttribute('aria-activedescendant')).toMatch(/-en$/)
  await key('Enter')
  expect(latest.locale).toBe('en')
  expect(onLocaleChange).toHaveBeenLastCalledWith('en')
  expect(latest.fields.map(f => f.title)).toEqual(['Your name', 'Fruit'])

  // Focus stays on the pill after a pick, so the keyboard carries on from it
  expect(document.activeElement).toBe(button)

  // Escape closes without changing the language
  await key('ArrowDown')
  await key('End')
  expect(button.getAttribute('aria-controls')).toBeTruthy()
  await key('Escape')
  expect(button.getAttribute('aria-expanded')).toBe('false')
  expect(button.getAttribute('aria-controls')).toBeNull()
  expect(latest.locale).toBe('en')
  expect(document.activeElement).toBe(button)

  // Tab moves on, closing the list without picking
  await key('ArrowDown')
  await key('End')
  await key('Tab')
  expect(button.getAttribute('aria-expanded')).toBe('false')
  expect(latest.locale).toBe('en')
})

test('two forms on one page give their lists different ids', async () => {
  const settings = { locale: 'en', languages: ['fr'], enableLanguageSwitcher: true }

  await act(async () =>
    root.render(
      <>
        <Harness state={initialState(settings)} />
        <Harness state={initialState(settings)} />
      </>
    )
  )

  const buttons = [...container.querySelectorAll<HTMLButtonElement>('.heyform-language-switcher')]

  await act(async () => buttons.forEach(button => button.click()))

  const ids = [...document.querySelectorAll('[role="listbox"]')].map(list => list.id)

  expect(ids).toHaveLength(2)
  expect(new Set(ids).size).toBe(2)
})

test('the compact badge keeps the words where each language puts them', () => {
  const words = (code: string) => getBrandingWords(locales[code].translation['Made with HeyForm'])

  expect(words('en')).toEqual({ before: 'Powered by', after: '' })
  expect(words('fr')).toEqual({ before: 'Fabriqué avec', after: '' })
  expect(words('ja')).toEqual({ before: '', after: 'で作成' })
  expect(words('zh-cn')).toEqual({ before: '使用', after: '创建表单' })
  // Turkish names HeyForm before the logo, so the badge doesn't say it twice
  expect(words('tr')).toEqual({ before: '', after: 'ile yapılmıştır' })
})

test('the switcher shows only when it is on and the form has another language', async () => {
  for (const settings of [
    { locale: 'en', languages: ['fr'] },
    { locale: 'en', languages: [], enableLanguageSwitcher: true },
    { locale: 'en', languages: ['en'], enableLanguageSwitcher: true }
  ]) {
    await act(async () =>
      root.render(<Harness key={JSON.stringify(settings)} state={initialState(settings)} />)
    )
    expect(container.querySelector('.heyform-language-switcher')).toBeNull()
  }
})

test('languages are the primary one first, then each translation once', () => {
  expect(getSwitcherLanguages({ locale: 'de', languages: ['FR', 'de', 'pt_BR'] })).toEqual([
    'de',
    'fr',
    'pt-br'
  ])
  expect(
    getSwitcherLanguages({ sourceLanguage: 'ZH_CN', locale: 'en', languages: ['en', 'zh-cn'] })
  ).toEqual(['zh-cn', 'en'])
  expect(getLanguageName('zh-cn')).toBe('中文 (简体)')
  expect(getLanguageName('zh-tw')).toBe('中文 (繁體)')
  expect(getSwitcherLanguages(undefined)).toEqual(['en'])
  expect(getLanguageName('de')).toBe('Deutsch (Sie)')
  expect(getLanguageName('de-x-informal')).toBe('Deutsch (du)')
  expect(getLanguageCountry('de-x-informal')).toBe('de')
  expect(getLanguageName('id')).toBe('Bahasa Indonesia')
  // English is offered as two languages, each with its own flag; Traditional Chinese has none
  expect(getLanguageName('en')).toBe('English (US)')
  expect(getLanguageName('en-gb')).toBe('English (UK)')
  expect(getLanguageCountry('en-gb')).toBe('gb')
  expect(getLanguageCountry('zh-tw')).toBeUndefined()
  expect(getLanguageName('not a code')).toBe('not a code')
  expect(getLanguageCountry('pt-br')).toBe('br')
  expect(getLanguageCountry('xx')).toBeUndefined()
})

test('the pill names the form of address when the form offers both German variants', () => {
  const both = ['en', 'de', 'de-x-informal']
  expect(getLanguageShortCode('de', both)).toBe('Sie')
  expect(getLanguageShortCode('de-x-informal', both)).toBe('du')
  expect(getLanguageShortCode('en', both)).toBe('EN')
  // One German variant needs no qualifier, like every other language
  expect(getLanguageShortCode('de', ['en', 'de'])).toBe('DE')
  expect(getLanguageShortCode('de-x-informal', ['en', 'de-x-informal'])).toBe('DE')
})
