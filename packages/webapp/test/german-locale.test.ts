// @vitest-environment jsdom
import dayjs from 'dayjs'
import { createInstance } from 'i18next'
import { afterEach, expect, test, vi } from 'vitest'

import {
  getFormLanguage,
  getInitialFormLanguage,
  getLinkedFormLanguage,
  getRequestedLanguage,
  replaceFormLanguageInURL
} from '../src/pages/form/Render/utils/brower-language'
import { timeFromNow as publicTimeFromNow } from '../src/pages/form/Render/utils/date'
import { formatDay, getMonthNames, getWeekNames, timeFromNow } from '../src/utils/date'

import {
  getLanguageCountry,
  getLanguageName
} from '../../form-renderer/src/components/LanguageSwitcher'
import { locales } from '../../form-renderer/src/locales'
import { DATE_FORMATS } from '../src/consts/date'
import { LOCALE_COOKIE_NAME } from '../src/consts/env'
import {
  FORM_LANGUAGE_OPTIONS,
  LOCALE_OPTIONS,
  TEMPLATE_TITLE_LANGUAGES
} from '../src/consts/locale'
import { DEFAULT_PROJECT_NAMES } from '../src/consts/workspace'
import i18n, { getDashboardLanguage } from '../src/i18n'
import deInformal from '../src/locales/de-x-informal'
import de from '../src/locales/de.json'
import en from '../src/locales/en.json'
import formalTitles from '../src/locales/templates/de.json'

const informal = 'de-x-informal'

function strings(value: unknown, path = ''): Record<string, string> {
  if (typeof value === 'string') return { [path]: value }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      Object.entries(strings(child, path ? `${path}.${key}` : key))
    )
  )
}

const tokens = (text: string) =>
  (text.match(/\{\{[^}]+\}\}|<\/?[a-z][^>]*>|\$t\([^)]+\)/gi) || []).sort()

afterEach(async () => {
  vi.restoreAllMocks()
  await i18n.changeLanguage('en')
  document.cookie = `${LOCALE_COOKIE_NAME}=; Max-Age=0; Path=/`
  window.history.replaceState(null, '', '/')
})

test('both German catalogs retain every English key, placeholder, and HTML tag', () => {
  for (const [source, translated] of [
    [en, de],
    [en, deInformal],
    [locales.en.translation, locales.de.translation],
    [locales.en.translation, locales[informal].translation]
  ]) {
    const english = strings(source)
    const german = strings(translated)
    expect(Object.keys(german)).toEqual(expect.arrayContaining(Object.keys(english)))
    for (const [key, text] of Object.entries(english)) {
      expect(german[key]?.trim(), key).toBeTruthy()
      expect(tokens(german[key]), key).toEqual(tokens(text))
    }
  }
  expect(Object.keys(strings(deInformal)).sort()).toEqual(Object.keys(strings(de)).sort())
})

test('formal German has no informal address or informal imperatives', () => {
  for (const catalog of [de, locales.de.translation]) {
    for (const [key, text] of Object.entries(strings(catalog))) {
      if (key.startsWith('languages.')) continue
      expect(text, key).not.toMatch(/\b(du|dich|dir|dein\w*)\b/i)
      expect(text, key).not.toMatch(
        /\b(Versuche|Nutze|Erstelle|Wähle|Gib|Füge|Sende|Lege|Ordne|Aktualisiere|Verschiebe|Prüfe|Öffne|Klicke|Melde|Lade|Kontaktiere)\b/i
      )
    }
  }
})

test('informal German never inherits formal direct address from the base catalogs', () => {
  for (const catalog of [deInformal, locales[informal].translation]) {
    for (const [key, text] of Object.entries(strings(catalog))) {
      // The language labels intentionally name both forms of address.
      if (key.startsWith('languages.')) continue
      expect(text, key).not.toMatch(/\b(Sie|Ihnen|Ihr\w*)\b/)
    }
  }
})

test('German variants are available separately in the dashboard and form selectors', () => {
  for (const options of [LOCALE_OPTIONS, FORM_LANGUAGE_OPTIONS]) {
    for (const code of ['de', informal]) expect(options.some(l => l.value === code)).toBe(true)
  }
  expect(getLanguageName('de')).toBe('Deutsch (Sie)')
  expect(getLanguageName(informal)).toBe('Deutsch (du)')
  expect(getLanguageCountry(informal)).toBe('de')
  expect(getDashboardLanguage('DE_X_INFORMAL')).toBe(informal)
  for (const code of ['de', 'de-DE', 'de-AT', 'de-CH']) {
    expect(getDashboardLanguage(code)).toBe('de')
  }
})

test('choosing informal German persists the exact code and uses informal merged resources', async () => {
  await i18n.changeLanguage(informal)
  expect(i18n.resolvedLanguage).toBe(informal)
  expect(document.documentElement.lang).toBe(informal)
  expect(document.documentElement.dir).toBe('ltr')
  expect(document.cookie).toContain(`${LOCALE_COOKIE_NAME}=${informal}`)
  expect(getDashboardLanguage(informal)).toBe(informal)
  expect(i18n.t('user.name')).toBe('Dein Name')
  expect(i18n.t('Type your answer')).toBe('Gib deine Antwort ein')
  await i18n.changeLanguage('de')
  expect(i18n.t('user.name')).toBe('Ihr Name')
  expect(i18n.t('Type your answer')).toBe('Geben Sie Ihre Antwort ein')
})

test('source language, browser preferences, and explicit links keep the variants distinct', () => {
  // Browsers never name a form of address, so German browsers keep the form's German source.
  const settings = { sourceLanguage: informal, languages: ['de', 'en'] }
  for (const browser of ['de', 'de-DE', 'de-CH']) {
    expect(getInitialFormLanguage(settings, undefined, [browser])).toBe(informal)
    expect(getInitialFormLanguage(settings, 'de', [browser])).toBe('de')
    expect(getInitialFormLanguage(settings, informal, [browser])).toBe(informal)
    expect(
      getInitialFormLanguage({ sourceLanguage: 'de', languages: [informal] }, undefined, [browser])
    ).toBe('de')
  }
  // A browser that does name informal German gets it
  expect(
    getInitialFormLanguage({ sourceLanguage: 'de', languages: [informal] }, undefined, [informal])
  ).toBe(informal)
  // A form in another language offering both prefers formal German for ordinary German browsers.
  for (const browser of ['de', 'de-DE', 'de-CH']) {
    expect(
      getInitialFormLanguage({ sourceLanguage: 'en', languages: [informal, 'de'] }, undefined, [
        browser
      ])
    ).toBe('de')
  }
  expect(getInitialFormLanguage(settings, undefined, [])).toBe(informal)
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(informal)
  expect(getFormLanguage(Object.keys(locales))).toBe(informal)
  expect(getRequestedLanguage('DE_X_INFORMAL', 'de', [informal])).toBe(informal)
  expect(getRequestedLanguage(informal, 'en', [])).toBeUndefined()
  expect(getInitialFormLanguage({ locale: 'de' }, undefined, ['de-DE'])).toBe('de')
  expect(
    getInitialFormLanguage({ locale: 'en', languages: [informal] }, undefined, ['de-DE'])
  ).toBe(informal)
  window.history.replaceState(null, '', '/form/test?ref=email#question')
  replaceFormLanguageInURL(getLinkedFormLanguage(settings, informal))
  expect(window.location.search).toBe(`?ref=email&lang=${informal}`)
  expect(window.location.hash).toBe('#question')
  expect(
    getLinkedFormLanguage(settings, new URL(window.location.href).searchParams.get('lang'))
  ).toBe(informal)
})

test.each(['de', informal])('%s uses German plural rules and interpolates counts', async lng => {
  const instance = createInstance()
  await instance.init({
    lng,
    resources: {
      [lng]: { translation: { ...(lng === 'de' ? de : deInformal), ...locales[lng].translation } }
    }
  })
  expect(instance.t('reportMeta', { count: 1 })).toBe('1 Einreichung')
  expect(instance.t('reportMeta', { count: 2 })).toBe('2 Einreichungen')
  expect(instance.t('reportMeta', { count: 0 })).toBe('Noch keine Einreichungen')
  expect(instance.t('members.invite.sentSuccess', { count: 2 })).toBe('2 Einladungen gesendet')
  expect(instance.t('Choose up to {{max}} choices', { max: 3 })).toBe(
    lng === 'de'
      ? 'Wählen Sie bis zu 3 Auswahlmöglichkeiten'
      : 'Wähle bis zu 3 Auswahlmöglichkeiten'
  )
})

test('informal German shares neutral template titles, project names, and German formatting', () => {
  expect(TEMPLATE_TITLE_LANGUAGES[informal]).toBe('de')
  expect(Object.keys(formalTitles)).toHaveLength(201)
  expect(DEFAULT_PROJECT_NAMES[informal]).toBe(DEFAULT_PROJECT_NAMES.de)
  const date = dayjs('2026-12-06T18:30:00').locale(informal)
  expect(DATE_FORMATS[informal]).toEqual(DATE_FORMATS.de)
  expect(date.format(DATE_FORMATS[informal].date)).toBe('06.12.2026 18:30')
  expect(date.format('MMMM')).toBe('Dezember')
  expect(formatDay(date, informal)).toBe('06.12.2026')
  expect(getMonthNames(informal)).toEqual(getMonthNames('de'))
  expect(getWeekNames(informal)).toEqual(getWeekNames('de'))
  expect(timeFromNow(date.unix(), informal)).toBe(timeFromNow(date.unix(), 'de'))
  expect(publicTimeFromNow(date.unix(), informal)).toBe(publicTimeFromNow(date.unix(), 'de'))
  expect(date.add(2, 'day').from(date)).toBe('in 2 Tagen')
})
