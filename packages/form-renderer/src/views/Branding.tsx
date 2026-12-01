import clsx from 'clsx'
import { FC } from 'react'
import { Trans } from 'react-i18next'

import { useTranslation } from '../utils'

import { LogoIcon } from '../components'
import { LanguageSwitcher, isLanguageSwitcherShown } from '../components/LanguageSwitcher'
import { useStore } from '../store'

// The words around "HeyForm" in a language's badge text, such as "Made with" or, in Japanese,
// "で作成", for the compact badge that stacks them above the name
function getBrandingWords(text: string): string {
  const [before = '', after = ''] = text.split('<icon></icon>')

  return [before, after.replace('<span>HeyForm</span>', '')]
    .map(part => part.replace(/<[^>]*>/g, '').trim())
    .filter(Boolean)
    .join(' ')
}

// `compact` stacks the words above "HeyForm" in smaller type, so the badge fits on one row
// beside the language menu and the footer's buttons
export const Branding: FC<{ compact?: boolean }> = ({ compact }) => {
  const { state } = useStore()
  const { t } = useTranslation()

  if (state.settings?.removeBranding) {
    return null
  }

  if (compact) {
    const words = getBrandingWords(t('Made with HeyForm'))

    return (
      <a
        className="heyform-branding heyform-branding-compact"
        href="https://heyform.net/?ref=badge"
        target="_blank"
      >
        <LogoIcon className="heyform-branding-logo" />
        <span className="heyform-branding-text">
          {words && <span className="heyform-branding-words">{words}</span>}
          <span className="heyform-branding-name">HeyForm</span>
        </span>
      </a>
    )
  }

  return (
    <a className="heyform-branding" href="https://heyform.net/?ref=badge" target="_blank">
      <Trans
        t={t}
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
