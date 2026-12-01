// @vitest-environment jsdom
import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { getRespondentFields } from '../src/utils'

import {
  LanguageSwitcher,
  getLanguageFlag,
  getLanguageName,
  getSwitcherLanguages
} from '../src/components/LanguageSwitcher'
import { initI18n } from '../src/i18n'
import { type IState, StoreContext, StoreReducer } from '../src/store'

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
          { locale: 'en', languages: ['fr'], enableLanguageSwitcher: true },
          onLocaleChange
        )}
      />
    )
  )

  const select = container.querySelector('.heyform-language-switcher select')!

  expect([...select.options].map(o => o.value)).toEqual(['en', 'fr'])
  expect([...select.options].map(o => o.textContent)).toEqual(['🇬🇧 English', '🇫🇷 Français'])
  // The pill shows the language picked, with its flag
  expect(container.querySelector('.heyform-language-switcher-value')?.textContent).toBe(
    '🇬🇧EnglishEN'
  )
  expect(select.getAttribute('aria-label')).toBe('Language')

  await act(async () => {
    select.value = 'fr'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })

  expect(latest.locale).toBe('fr')
  expect(latest.fields.map(f => f.title)).toEqual(['Votre nom', 'Fruit (fr)'])
  expect(latest.fields[1].properties?.choices?.[0].label).toBe('Pomme')
  expect(latest.values).toEqual({ name: 'Ada' })
  expect(latest.scrollIndex).toBe(1)
  expect(latest.passedFieldIds).toEqual(['name'])
  expect(onLocaleChange).toHaveBeenCalledWith('fr')
  // The switcher's own label follows the language
  expect(
    container.querySelector('.heyform-language-switcher select')!.getAttribute('aria-label')
  ).toBe('Langue')

  // And back again
  await act(async () => {
    select.value = 'en'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(latest.fields.map(f => f.title)).toEqual(['Your name', 'Fruit'])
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
    expect(container.querySelector('.heyform-language-switcher select')).toBeNull()
  }
})

test('languages are the primary one first, then each translation once', () => {
  expect(getSwitcherLanguages({ locale: 'de', languages: ['FR', 'de', 'pt_BR'] })).toEqual([
    'de',
    'fr',
    'pt-br'
  ])
  expect(getSwitcherLanguages(undefined)).toEqual(['en'])
  expect(getLanguageName('de')).toBe('Deutsch')
  expect(getLanguageName('not a code')).toBe('not a code')
  expect(getLanguageFlag('pt-br')).toBe('🇧🇷')
  expect(getLanguageFlag('xx')).toBeUndefined()
})
