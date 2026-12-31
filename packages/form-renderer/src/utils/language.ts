import type { FormModel, FormSettings } from '@heyform-inc/shared-types-enums'

export function normalizeLanguage(code?: string) {
  return code?.toLowerCase().replace(/_/g, '-')
}

export function getSourceLanguage(settings?: FormSettings) {
  return normalizeLanguage(settings?.sourceLanguage || settings?.locale) || 'en'
}

export function getLocaleTranslation(
  { settings, translations }: Pick<FormModel, 'settings' | 'translations'>,
  locale?: string
) {
  const code = normalizeLanguage(locale)
  if (!translations || !code || code === getSourceLanguage(settings)) return

  // Legacy callers may supply a translation dictionary without an enabled language list.
  if (settings?.languages && !settings.languages.some(lang => normalizeLanguage(lang) === code)) {
    return
  }
  if (translations[code]) return translations[code]

  const key = Object.keys(translations).find(lang => normalizeLanguage(lang) === code)
  return key ? translations[key] : undefined
}
