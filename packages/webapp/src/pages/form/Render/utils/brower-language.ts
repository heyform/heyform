import type { FormSettings } from '@heyform-inc/shared-types-enums'

function normalizeCode(code?: string) {
  return code?.toLowerCase().replace(/_/g, '-')
}

// Browsers name Chinese by script (zh-Hans, zh-Hant-TW) or by region (zh-HK, zh-SG). Forms
// have zh-cn for Simplified and zh-tw for Traditional.
function normalizeChinese(code?: string) {
  if (!code?.startsWith('zh-')) return code
  return /^zh-(hant|hk|mo|tw)(-|$)/.test(code) ? 'zh-tw' : 'zh-cn'
}

export function getPreferredLanguage(languages: string[], fallback: string) {
  const browserLanguage = normalizeCode(window.navigator.language)

  if (!browserLanguage) {
    return fallback
  }

  // Prefer an exact variant before considering its base language.
  return getRequestedLanguage(browserLanguage, undefined, languages) || fallback
}

export function getFormLanguage(languages: string[], formLocale?: string) {
  const locale = normalizeCode(formLocale)
  return locale && languages.includes(locale) ? locale : getPreferredLanguage(languages, 'en')
}

function getSourceLanguage(settings?: FormSettings): string {
  return normalizeCode(settings?.sourceLanguage || settings?.locale) || 'en'
}

// A `?lang=` naming a language the form has, as the form's code for it
export function getLinkedFormLanguage(settings?: FormSettings, requested?: unknown) {
  return getRequestedLanguage(requested, getSourceLanguage(settings), settings?.languages || [])
}

function isGerman(code?: string) {
  return code?.split('-')[0] === 'de'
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
  const source = getSourceLanguage(settings)
  const linked = getRequestedLanguage(requested, source, settings?.languages || [])

  if (linked) return linked

  for (const code of browserLanguages) {
    // Browsers don't name a form of address, so a German one keeps a German source, formal or
    // informal, rather than switching to the other variant
    const browser = normalizeCode(code)
    if (isGerman(browser) && browser !== 'de-x-informal' && isGerman(source)) return source

    const language = getRequestedLanguage(code, source, settings?.languages || [])
    if (language) return language
  }
  return source
}

// Puts a language in the link, or removes it when there's none. A language stays in the link
// once it's asked for or picked, even the browser's own, so a shared link opens in it for
// everyone.
export function replaceFormLanguageInURL(language?: string) {
  const url = new URL(window.location.href)
  if (language) {
    url.searchParams.set('lang', language)
  } else {
    url.searchParams.delete('lang')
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
  const code = typeof value === 'string' ? normalizeChinese(normalizeCode(value.trim())) : undefined

  if (!code) return

  const available = [formLocale, ...translationLanguages]
    .map(normalizeCode)
    .filter((lang): lang is string => !!lang)
  const base = (lang: string) => lang.split('-')[0]

  return (
    available.find(lang => lang === code) ||
    available.find(lang => lang === base(code)) ||
    available.find(lang => base(lang) === code) ||
    // A regional German browser (de-AT, de-CH) can use informal German when it is the only one.
    (base(code) === 'de' ? available.find(lang => lang === 'de-x-informal') : undefined)
  )
}
