import clsx from 'clsx'
import { FC } from 'react'
import { Trans } from 'react-i18next'

import { useTranslation } from '../utils'

import { LogoIcon } from '../components'
import { LanguageSwitcher, isLanguageSwitcherShown } from '../components/LanguageSwitcher'
import { useStore } from '../store'

// The words around "HeyForm" in a language's badge text, where that language puts them: before
// it, such as "Made with", or after it, such as Japanese "で作成" or Turkish "ile yapılmıştır"
export function getBrandingWords(text: string): { before: string; after: string } {
  const plain = (part: string) =>
    part
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  let [before = '', after = ''] = text.split('<icon></icon>')

  after = after.replace('<span>HeyForm</span>', '')

  // A text that names HeyForm before the logo, as the Turkish one does, puts its words after it
  const name = before.indexOf('HeyForm')

  if (name > -1) {
    after = `${before.slice(name + 'HeyForm'.length)} ${after}`
    before = before.slice(0, name)
  }

  return { before: plain(before), after: plain(after) }
}

// `compact` puts the words in smaller type, those before "HeyForm" above it, so the badge fits
// on one row beside the language menu and the footer's buttons
export const Branding: FC<{ compact?: boolean }> = ({ compact }) => {
  const { state } = useStore()
  const { t } = useTranslation()

  if (state.settings?.removeBranding) {
    return null
  }

  if (compact) {
    const { before, after } = getBrandingWords(t('Made with HeyForm'))

    return (
      <a
        className="heyform-branding heyform-branding-compact"
        href="https://heyform.net/?ref=badge"
        target="_blank"
      >
        <LogoIcon className="heyform-branding-logo" />
        <span className="heyform-branding-text">
          {before && <span className="heyform-branding-words">{before}</span>}
          <span className="heyform-branding-name">
            HeyForm
            {after && <span className="heyform-branding-words"> {after}</span>}
          </span>
        </span>
      </a>
    )
  }

  return (
    <a className="heyform-branding" href="https://heyform.net/?ref=badge" target="_blank">
      <Trans
        tOptions={{ lng: state.locale }}
        i18nKey="Made with HeyForm"
        components={{
          icon: <LogoIcon className="inline h-4 w-4" />,
          span: <span className="font-medium" />
        }}
      />
    </a>
  )
}

export const WelcomeBranding: FC = () => {
  const { state } = useStore()

  return (
    <div
      className={clsx('heyform-footer heyform-welcome-footer', {
        'heyform-footer-with-language': isLanguageSwitcherShown(state.settings)
      })}
    >
      <div className="heyform-footer-wrapper">
        <div className="heyform-footer-left">
          <LanguageSwitcher />
        </div>
        <div className="heyform-footer-right">
          <Branding compact={isLanguageSwitcherShown(state.settings)} />
        </div>
      </div>
    </div>
  )
}
