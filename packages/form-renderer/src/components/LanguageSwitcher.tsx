import type { FC } from 'react'
import { useMemo } from 'react'

import { useTranslation } from '../utils'

import { useStore } from '../store'

function normalizeCode(code?: string) {
  return code?.toLowerCase().replace(/_/g, '-')
}

// A language's name in that language, such as "Français", so a respondent finds their own
export function getLanguageName(code: string): string {
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code)

    if (name) {
      return name.charAt(0).toLocaleUpperCase(code) + name.slice(1)
    }
  } catch {
    // An unknown code shows as itself
  }

  return code
}

// The form's languages a respondent can pick: its primary language, then its translations
export function getSwitcherLanguages(settings?: {
  locale?: string
  languages?: string[]
}): string[] {
  const languages = [settings?.locale || 'en', ...(settings?.languages || [])]
    .map(normalizeCode)
    .filter((code): code is string => !!code)

  return Array.from(new Set(languages))
}

// Whether the form shows the language switcher: it's on and the form has another language
export function isLanguageSwitcherShown(settings?: {
  locale?: string
  languages?: string[]
  enableLanguageSwitcher?: boolean
}): boolean {
  return !!settings?.enableLanguageSwitcher && getSwitcherLanguages(settings).length > 1
}

export const LanguageSwitcher: FC = () => {
  const { t } = useTranslation()
  const { state, dispatch } = useStore()
  const languages = useMemo(() => getSwitcherLanguages(state.settings), [state.settings])

  if (!isLanguageSwitcherShown(state.settings)) {
    return null
  }

  function handleChange(locale: string) {
    dispatch({
      type: 'setLocale',
      payload: { locale }
    })
    state.onLocaleChange?.(locale)
  }

  return (
    <select
      className="heyform-language-switcher"
      value={state.locale}
      aria-label={t('Language')}
      onChange={event => handleChange(event.target.value)}
    >
      {languages.map(code => (
        <option key={code} value={code} lang={code}>
          {getLanguageName(code)}
        </option>
      ))}
    </select>
  )
}
