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

  useEffect(() => {
    let redirectUrl = field.properties?.redirectUrl

    if (state.customUrlRedirects && field.properties?.redirectOnCompletion && redirectUrl) {
      const delay = (field.properties?.redirectDelay || 0) * 1_000

      if (!isURL(redirectUrl)) {
        redirectUrl = 'https://' + redirectUrl
      }

      setTimeout(() => {
        window.location.href = redirectUrl as string
      }, delay)
    }
  }, [])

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
