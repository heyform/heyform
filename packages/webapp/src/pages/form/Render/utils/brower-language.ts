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

// The language a `?lang=` parameter asks for, when the form is available in it: its primary
// language or one of its translations. A region the form doesn't have falls back to the base
// language (`en-US` to `en`), and a bare base language matches a regional one (`pt` to `pt-br`),
// preferring the primary language. Anything else is ignored, so the form keeps its primary one.
export function getRequestedLanguage(
  requested: unknown,
  formLocale?: string,
  translationLanguages: string[] = []
): string | undefined {
  const value = Array.isArray(requested) ? requested[0] : requested
  const code = typeof value === 'string' ? normalizeCode(value.trim()) : undefined

  if (!code) {
    return
  }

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
