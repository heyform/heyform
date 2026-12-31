// @vitest-environment jsdom
import dayjs from 'dayjs'
import { createInstance } from 'i18next'
import { expect, test } from 'vitest'

import { getRequestedLanguage } from '../src/pages/form/Render/utils/brower-language'
import { getMonthNames } from '../src/utils/date'

import {
  getLanguageCountry,
  getLanguageName
} from '../../form-renderer/src/components/LanguageSwitcher'
import { locales } from '../../form-renderer/src/locales'
import { DATE_FORMATS } from '../src/consts/date'
import { FORM_LANGUAGE_OPTIONS, LOCALE_OPTIONS } from '../src/consts/locale'
import { getDashboardLanguage } from '../src/i18n'
import en from '../src/locales/en.json'
import sv from '../src/locales/sv.json'

function strings(value: unknown, path = ''): Record<string, string> {
  if (typeof value === 'string') {
    return { [path]: value }
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      Object.entries(strings(child, path ? `${path}.${key}` : key))
    )
  )
}

const tokens = (text: string) =>
  (text.match(/\{\{[^}]+\}\}|<\/?[a-z][^>]*>|\$t\([^)]+\)/gi) || []).sort()

test('Swedish keeps all keys, parameters, and markup of the English dashboard and renderer', () => {
  for (const [english, swedish] of [
    [en, sv],
    [locales.en.translation, locales.sv.translation]
  ] as const) {
    const source = strings(english)
    const translated = strings(swedish)

    for (const key of Object.keys(source)) {
      expect(translated[key], key).toBeTruthy()
    }

    for (const [key, text] of Object.entries(translated)) {
      const original = source[key]

      expect(original, key).toBeDefined()
      expect(tokens(text), key).toEqual(tokens(original))
    }
  }
})

test('Swedish can be selected for the dashboard and respondent forms, including regional codes', () => {
  expect(LOCALE_OPTIONS.find(option => option.value === 'sv')?.label).toBe('languages.sv.original')
  expect(FORM_LANGUAGE_OPTIONS.some(option => option.value === 'sv')).toBe(true)
  expect(getDashboardLanguage('sv-SE')).toBe('sv')
  expect(getDashboardLanguage('SV')).toBe('sv')
  expect(getRequestedLanguage('sv-SE', 'en', ['sv'])).toBe('sv')
  expect(getLanguageName('sv')).toBe('Svenska')
  expect(getLanguageCountry('sv')).toBe('se')
})

test('Swedish plural rules and key renderer strings resolve cleanly', async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: 'sv',
    resources: { sv: { translation: { ...sv, ...locales.sv.translation } } },
    interpolation: { escapeValue: false }
  })

  for (const [count, expected] of [
    [0, 'Inga svar ännu'],
    [1, '1 svar'],
    [2, '2 svar'],
    [5, '5 svar']
  ] as const) {
    expect(i18n.t('form.customReport.metadata', { count })).toBe(expected)
    expect(i18n.t('reportMeta', { count })).toBe(expected)
  }

  expect(i18n.t('members.invite.sentSuccess', { count: 1 })).toBe('1 inbjudan skickad')
  expect(i18n.t('members.invite.sentSuccess', { count: 2 })).toBe('2 inbjudningar skickade')
  expect(i18n.t('apiAccess.workspaceCount', { count: 1 })).toBe('1 arbetsyta')
  expect(i18n.t('apiAccess.workspaceCount', { count: 5 })).toBe('5 arbetsytor')
  expect(i18n.t('form.builder.logic.rule.ruleCount', { count: 1 })).toBe('1 regel har angetts')
  expect(i18n.t('form.builder.logic.rule.ruleCount', { count: 5 })).toBe('5 regler har angetts')
  expect(i18n.t('This field is required')).toBe('Det här fältet är obligatoriskt')
  expect(i18n.t('Germany')).toBe('Tyskland')
  expect(i18n.t('Choose up to {{max}} choices', { max: 3 })).toBe('Välj upp till 3 alternativ')
})

test('Swedish dates use ISO 8601 format, local month names, and a 24-hour clock', () => {
  const date = dayjs('2026-12-06T18:30:00').locale('sv')
  expect(date.format(DATE_FORMATS.sv.date)).toBe('2026-12-06 18:30')
  expect(date.format('MMMM')).toBe('december')
  expect(getMonthNames('sv')[0]).toBe('jan')
  expect(date.add(2, 'day').from(date)).toBe('om 2 dagar')
})
