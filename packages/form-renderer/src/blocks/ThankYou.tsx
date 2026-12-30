import clsx from 'clsx'
import type { FC } from 'react'
import { useEffect } from 'react'

import { isURL, useTranslation } from '../utils'

import { useStore } from '../store'
import { WelcomeBranding } from '../views/Branding'
import type { BlockProps } from './Block'
import { Block } from './Block'
import { EndingEmbeds } from './EndingEmbeds'

export const ThankYou: FC<BlockProps> = ({ field, className, children, ...restProps }) => {
  const { state } = useStore()
  const { t } = useTranslation()
  const { redirectOnCompletion, redirectUrl, redirectDelay } = field.properties || {}

  useEffect(() => {
    // A bare domain such as example.com gets https://, while other schemes never redirect
    const url =
      typeof redirectUrl === 'string' && !/^[a-z][a-z\d+.-]*:/i.test(redirectUrl.trim())
        ? 'https://' + redirectUrl.trim()
        : redirectUrl

    if (state.customUrlRedirects && redirectOnCompletion && url && isURL(url)) {
      const delay = (redirectDelay || 0) * 1_000

      const timer = setTimeout(() => {
        window.location.href = url
      }, delay)

      return () => clearTimeout(timer)
    }
  }, [state.customUrlRedirects, redirectOnCompletion, redirectUrl, redirectDelay])

  return (
    <>
      <Block
        className={clsx('heyform-empty-state heyform-thank-you', className)}
        field={field}
        isScrollable={false}
        {...restProps}
      >
        {state.pseudonymId && (
          <div className="heyform-pseudonym-id">
            <span>{t('Response ID')}:</span>
            <strong>{state.pseudonymId}</strong>
          </div>
        )}
        <EndingEmbeds field={field} title={t('Embedded content')} />
        {children}
      </Block>
      <WelcomeBranding />
    </>
  )
}
