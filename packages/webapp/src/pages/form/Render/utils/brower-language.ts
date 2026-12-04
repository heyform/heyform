import type { FormSettings } from '@heyform-inc/shared-types-enums'

function normalizeCode(code?: string) {
  return code?.toLowerCase().replace(/_/g, '-')
}

export function getPreferredLanguage(languages: string[], fallback: string) {
  const browserLanguage = normalizeCode(window.navigator.language)

  if (!browserLanguage) {
    return fallback
  }

  const lang = languages.find(lang => {
    const code = normalizeCode(lang)!

    return (
      code === browserLanguage ||
      browserLanguage.startsWith(code) ||
      code.startsWith(browserLanguage)
    )
  })

  return lang || fallback
}

export function getFormLanguage(languages: string[], formLocale?: string) {
  const locale = normalizeCode(formLocale)
  return locale && languages.includes(locale) ? locale : getPreferredLanguage(languages, 'en')
}

// The respondent's preferred languages, most preferred first
function getBrowserLanguages(): string[] {
  const { languages, language } = window.navigator
  return languages?.length ? [...languages] : language ? [language] : []
}

// A `?lang=` the form has wins. Without one, the form opens in the first of the respondent's
// browser languages that it has, and otherwise in its source language.
export function getInitialFormLanguage(
  settings?: FormSettings,
  requested?: unknown,
  browserLanguages: string[] = getBrowserLanguages()
): string {
  const { sourceLanguage, locale, languages = [] } = settings || {}
  const source = normalizeCode(sourceLanguage || locale) || 'en'

  for (const code of [requested, ...browserLanguages]) {
    const language = getRequestedLanguage(code, source, languages)
    if (language) return language
  }
  return source
}

export function replaceFormLanguageInURL(language: string, settings?: FormSettings) {
  const url = new URL(window.location.href)
  if (language === getInitialFormLanguage(settings)) {
    if (!url.searchParams.has('lang')) return
    url.searchParams.delete('lang')
  } else {
    url.searchParams.set('lang', language)
  }
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url)
}

// Match a requested translation by exact code, base language, then region.
export function getRequestedLanguage(
  requested: unknown,
  formLocale?: string,
  translationLanguages: string[] = []
): string | undefined {
  const value = Array.isArray(requested) ? requested[0] : requested
  const code = typeof value === 'string' ? normalizeCode(value.trim()) : undefined

  if (!code) return

  const available = [formLocale, ...translationLanguages]
    .map(normalizeCode)
    .filter((lang): lang is string => !!lang)
  const base = (lang: string) => lang.split('-')[0]

  return (
    available.find(lang => lang === code) ||
    available.find(lang => lang === base(code)) ||
    available.find(lang => base(lang) === code)
  )
}
