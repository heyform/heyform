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
import ru from '../src/locales/ru.json'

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

test('Russian covers the English dashboard and renderer without losing parameters or markup', () => {
  for (const [english, russian] of [
    [en, ru],
    [locales.en.translation, locales.ru.translation]
  ]) {
    const source = strings(english)
    const translated = strings(russian)

    for (const [key, text] of Object.entries(source)) {
      expect(translated[key], key).toBeTruthy()
      expect(tokens(translated[key]), key).toEqual(tokens(text))
    }

    for (const key of Object.keys(translated).filter(key => !(key in source))) {
      expect(key).toMatch(/_(few|many)$/)
      expect(source[key.replace(/_(few|many)$/, '_other')], key).toBeDefined()
    }
  }
})

test('Russian can be selected for the dashboard and respondent forms, including regional codes', () => {
  expect(LOCALE_OPTIONS.find(option => option.value === 'ru')?.label).toBe('languages.ru.original')
  expect(FORM_LANGUAGE_OPTIONS.some(option => option.value === 'ru')).toBe(true)
  expect(getDashboardLanguage('ru-RU')).toBe('ru')
  expect(getDashboardLanguage('RU')).toBe('ru')
  expect(getRequestedLanguage('ru-RU', 'en', ['ru'])).toBe('ru')
  expect(getLanguageName('ru')).toBe('Русский')
  expect(getLanguageCountry('ru')).toBe('ru')
})

test('Russian plural rules cover zero, one, few, many and fractional counts', async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: 'ru',
    resources: { ru: { translation: { ...ru, ...locales.ru.translation } } },
    interpolation: { escapeValue: false }
  })

  for (const [count, expected] of [
    [0, 'Ответов пока нет'],
    [1, '1 ответ'],
    [2, '2 ответа'],
    [5, '5 ответов'],
    [11, '11 ответов'],
    [21, '21 ответ'],
    [22, '22 ответа'],
    [1.5, '1.5 ответа']
  ] as const) {
    expect(i18n.t('form.customReport.metadata', { count })).toBe(expected)
    expect(i18n.t('reportMeta', { count })).toBe(expected)
  }

  expect(i18n.t('members.invite.sentSuccess', { count: 2 })).toBe('Отправлено 2 приглашения')
  expect(i18n.t('apiAccess.workspaceCount', { count: 5 })).toBe('5 рабочих пространств')
  expect(i18n.t('form.builder.logic.rule.ruleCount', { count: 22 })).toBe('Настроено 22 правила')
  expect(i18n.t('This field is required')).toBe('Заполните это поле')
  expect(i18n.t('Germany')).toBe('Германия')
  expect(i18n.t('Choose up to {{max}} choices', { max: 3 })).toBe('Выберите не более 3 вариантов')
})

test('Russian dates use local month names and a 24-hour clock', () => {
  const date = dayjs('2026-12-06T18:30:00').locale('ru')
  expect(date.format(DATE_FORMATS.ru.date)).toBe('06.12.2026 18:30')
  expect(date.format('MMMM')).toBe('декабрь')
  expect(getMonthNames('ru')[0]).toBe('янв.')
  expect(date.add(2, 'day').from(date)).toBe('через 2 дня')
})
