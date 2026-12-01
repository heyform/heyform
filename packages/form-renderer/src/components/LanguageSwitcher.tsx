import { IconChevronDown } from '@tabler/icons-react'
import type { FC } from 'react'
import { useMemo } from 'react'

import { useTranslation } from '../utils'

import { useStore } from '../store'

function normalizeCode(code?: string) {
  return code?.toLowerCase().replace(/_/g, '-')
}

// A flag for each language the form can be shown in, to find one's own at a glance
const LANGUAGE_FLAGS: Record<string, string> = {
  cs: '🇨🇿',
  de: '🇩🇪',
  en: '🇬🇧',
  es: '🇪🇸',
  fr: '🇫🇷',
  id: '🇮🇩',
  it: '🇮🇹',
  ja: '🇯🇵',
  pl: '🇵🇱',
  'pt-br': '🇧🇷',
  tr: '🇹🇷',
  'zh-cn': '🇨🇳',
  'zh-tw': '🇹🇼'
}

export function getLanguageFlag(code: string): string | undefined {
  return LANGUAGE_FLAGS[code]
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

  const flag = getLanguageFlag(state.locale)

  // A pill like the footer's other buttons, with the native menu laid over it, so picking a
  // language works the same everywhere, keyboards and screen readers included
  return (
    <div className="heyform-language-switcher">
      <span className="heyform-language-switcher-value" aria-hidden="true">
        {flag && <span className="heyform-language-switcher-flag">{flag}</span>}
        <span className="heyform-language-switcher-name">{getLanguageName(state.locale)}</span>
        <span className="heyform-language-switcher-code">
          {state.locale.split('-')[0].toUpperCase()}
        </span>
        <IconChevronDown className="heyform-language-switcher-icon" />
      </span>
      <select
        value={state.locale}
        aria-label={t('Language')}
        onChange={event => handleChange(event.target.value)}
      >
        {languages.map(code => {
          const optionFlag = getLanguageFlag(code)

          return (
            <option key={code} value={code} lang={code}>
              {optionFlag ? `${optionFlag} ${getLanguageName(code)}` : getLanguageName(code)}
            </option>
          )
        })}
      </select>
    </div>
  )
}
