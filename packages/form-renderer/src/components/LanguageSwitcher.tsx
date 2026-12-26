import type { FormSettings } from '@heyform-inc/shared-types-enums'
import type { Options as PopperOptions } from '@popperjs/core/lib/types'
import { IconCheck, IconChevronDown } from '@tabler/icons-react'
import clsx from 'clsx'
import type { FC, KeyboardEvent } from 'react'
import { useEffect, useId, useMemo, useState } from 'react'

import { useTranslation } from '../utils'
import { getSourceLanguage, normalizeLanguage } from '../utils/language'

import { useStore } from '../store'
import { FlagIcon } from './FlagIcon'
import { Popup } from './Popup'

// The country whose flag stands for each language, drawn with flag-icons like the country
// picker's flags, so it looks the same on every platform. Traditional Chinese has none.
const LANGUAGE_COUNTRIES: Record<string, string> = {
  ar: 'sa',
  cs: 'cz',
  de: 'de',
  'de-x-informal': 'de',
  en: 'us',
  'en-gb': 'gb',
  es: 'es',
  fr: 'fr',
  id: 'id',
  it: 'it',
  ja: 'jp',
  pl: 'pl',
  'pt-br': 'br',
  ru: 'ru',
  sv: 'se',
  tr: 'tr',
  'zh-cn': 'cn'
}

// Form codes distinguish English regions and Chinese scripts.
const DISPLAY_CODES: Record<string, string> = {
  en: 'en-US',
  'zh-cn': 'zh-Hans',
  'zh-tw': 'zh-Hant'
}

// Intl calls it "Indonesia", the country; its speakers call the language this
const LANGUAGE_NAMES: Record<string, string> = {
  de: 'Deutsch (Sie)',
  'de-x-informal': 'Deutsch (du)',
  id: 'Bahasa Indonesia'
}

// Both German variants share a flag, so a form offering both names the form of address in the
// pill too, where small screens otherwise show the flag alone
const ADDRESS_CODES: Record<string, string> = {
  de: 'Sie',
  'de-x-informal': 'du'
}

// The pill's short code: the form of address when the form offers another German variant
export function getLanguageShortCode(code: string, languages: string[]): string {
  if (ADDRESS_CODES[code] && languages.some(lang => lang !== code && ADDRESS_CODES[lang])) {
    return ADDRESS_CODES[code]
  }
  return code.split('-')[0].toUpperCase()
}

export function getLanguageCountry(code: string): string | undefined {
  return LANGUAGE_COUNTRIES[code]
}

// A language's name in that language, such as "Français", so a respondent finds their own
export function getLanguageName(code: string): string {
  if (LANGUAGE_NAMES[code]) {
    return LANGUAGE_NAMES[code]
  }

  try {
    const displayCode = DISPLAY_CODES[code] ?? code
    const names = new Intl.DisplayNames([displayCode], {
      type: 'language',
      languageDisplay: 'standard',
      style: 'short'
    })
    const name = names.of(displayCode)
    if (name) {
      return (name.charAt(0).toLocaleUpperCase(displayCode) + name.slice(1))
        .replace('（', ' (')
        .replace('）', ')')
    }
  } catch {
    // An unknown code shows as itself
  }

  return code
}

// The form's languages a respondent can pick: its primary language, then its translations
export function getSwitcherLanguages(settings?: FormSettings): string[] {
  const languages = [getSourceLanguage(settings), ...(settings?.languages || [])]
    .map(normalizeLanguage)
    .filter((code): code is string => !!code)

  return Array.from(new Set(languages))
}

// Whether the form shows the language switcher: it's on and the form has another language
export function isLanguageSwitcherShown(settings?: FormSettings): boolean {
  return !!settings?.enableLanguageSwitcher && getSwitcherLanguages(settings).length > 1
}

const LanguageFlag: FC<{ code: string }> = ({ code }) => {
  const country = getLanguageCountry(code)
  return country ? <FlagIcon className="heyform-language-flag" countryCode={country} /> : null
}

const POPPER_OPTIONS: Partial<PopperOptions> = {
  placement: 'top-start',
  strategy: 'fixed',
  modifiers: [
    { name: 'offset', options: { offset: [0, 8] } },
    { name: 'computeStyles', options: { gpuAcceleration: false } }
  ]
}

// A pill like the footer's other buttons that opens a list of the form's languages, each with
// its flag. It follows the select-only combobox pattern: focus stays on the pill, and the arrow
// keys, Enter, Space and Escape work the list without reaching the form's own shortcuts.
export const LanguageSwitcher: FC = () => {
  const { t } = useTranslation()
  const { state, dispatch } = useStore()
  const languages = useMemo(() => getSwitcherLanguages(state.settings), [state.settings])
  const [ref, setRef] = useState<HTMLButtonElement | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [highlighted, setHighlighted] = useState(state.locale)
  // Unique per form, so two forms on one page don't share ids
  const listId = `heyform-language-list-${useId().replace(/:/g, '')}`
  const optionId = (code: string) => `${listId}-${code}`

  // The form's Enter shortcut stays off while the list is open, as for the country picker
  useEffect(() => {
    document.body.classList.toggle('heyform-dropdown-open', isOpen)
    return () => document.body.classList.remove('heyform-dropdown-open')
  }, [isOpen])

  // The highlighted language stays in view as the keys move it through a long list
  useEffect(() => {
    if (isOpen) {
      document.getElementById(optionId(highlighted))?.scrollIntoView?.({ block: 'nearest' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, highlighted])

  if (!isLanguageSwitcherShown(state.settings)) {
    return null
  }

  const shortCode = getLanguageShortCode(state.locale, languages)
  const isAddressShown = shortCode !== state.locale.split('-')[0].toUpperCase()

  function open() {
    setHighlighted(state.locale)
    setIsOpen(true)
  }

  function close() {
    setIsOpen(false)
    ref?.focus()
  }

  function pick(locale: string) {
    close()

    if (locale !== state.locale) {
      dispatch({
        type: 'setLocale',
        payload: { locale }
      })
      state.onLocaleChange?.(locale)
    }
  }

  function move(step: number) {
    const index = languages.indexOf(highlighted)
    setHighlighted(languages[Math.min(languages.length - 1, Math.max(0, index + step))])
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    // Tab moves on as usual, closing the list
    if (event.key === 'Tab') {
      return isOpen && setIsOpen(false)
    }

    const keys = ['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Escape', 'Home', 'End']

    if (!keys.includes(event.key) || (event.key === 'Escape' && !isOpen)) {
      return
    }

    event.preventDefault()
    event.stopPropagation()

    if (!isOpen) {
      return event.key !== 'Escape' && open()
    }

    switch (event.key) {
      case 'ArrowDown':
        return move(1)
      case 'ArrowUp':
        return move(-1)
      case 'Home':
        return setHighlighted(languages[0])
      case 'End':
        return setHighlighted(languages[languages.length - 1])
      case 'Escape':
        return close()
      default:
        return pick(highlighted)
    }
  }

  return (
    <>
      <button
        ref={setRef}
        type="button"
        className={clsx('heyform-language-switcher', {
          'heyform-language-switcher-flagged': !!getLanguageCountry(state.locale) && !isAddressShown
        })}
        role="combobox"
        aria-label={t('Language')}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-activedescendant={isOpen ? optionId(highlighted) : undefined}
        onClick={() => (isOpen ? close() : open())}
        onKeyDown={handleKeyDown}
        // Some browsers click a button when Space comes up, which would toggle the list again
        onKeyUp={event => event.key === ' ' && event.preventDefault()}
      >
        <LanguageFlag code={state.locale} />
        <span className="heyform-language-switcher-name">{getLanguageName(state.locale)}</span>
        <span className="heyform-language-switcher-code">{shortCode}</span>
        <IconChevronDown className="heyform-language-switcher-icon" />
      </button>

      <Popup
        visible={isOpen}
        referenceRef={ref as Element}
        popperOptions={POPPER_OPTIONS}
        // Closing by clicking outside the list returns focus to the pill
        onExited={() => isOpen && close()}
      >
        <div
          id={listId}
          className="heyform-select-popup heyform-language-menu"
          role="listbox"
          aria-label={t('Language')}
          onMouseLeave={() => setHighlighted(state.locale)}
        >
          {languages.map(code => (
            <div
              key={code}
              id={optionId(code)}
              role="option"
              lang={code}
              aria-selected={code === state.locale}
              className={clsx('heyform-radio', {
                'heyform-radio-selected': code === state.locale,
                'heyform-radio-highlighted': code === highlighted
              })}
              onMouseEnter={() => setHighlighted(code)}
              // Keeps focus on the pill, as the combobox pattern expects
              onMouseDown={event => event.preventDefault()}
              onClick={() => pick(code)}
            >
              <div className="heyform-radio-container">
                <div className="heyform-radio-content">
                  <LanguageFlag code={code} />
                  <span className="heyform-radio-label">{getLanguageName(code)}</span>
                </div>
                {code === state.locale && (
                  <div className="heyform-radio-icon">
                    <IconCheck />
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </Popup>
    </>
  )
}
