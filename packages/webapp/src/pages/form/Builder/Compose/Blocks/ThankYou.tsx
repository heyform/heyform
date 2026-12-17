import { EndingEmbeds } from '@heyform-inc/form-renderer'
import type { FC } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components'

import type { BlockProps } from './Block'
import { Block } from './Block'

export const ThankYou: FC<BlockProps> = ({ field, locale, ...restProps }) => {
  const { t } = useTranslation()
  const [isPreviewing, setIsPreviewing] = useState(false)

  const properties = field.properties
  const hasEmbeds =
    (properties?.enableEmbedUrl && !!properties.embedUrl) ||
    (properties?.enableEmbedHtml && !!properties.embedHtml)

  return (
    <Block
      className="heyform-thank-you heyform-empty-state"
      field={field}
      locale={locale}
      {...restProps}
    >
      {/* Embeds run someone else's code, so they don't load in a teammate's dashboard unasked */}
      {hasEmbeds &&
        (isPreviewing ? (
          <EndingEmbeds field={field} title={t('form.builder.settings.embedPreview')} />
        ) : (
          <div className="border-input mt-6 flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center">
            <p className="text-secondary text-sm">
              {t('form.builder.settings.embedPreviewNotice')}
            </p>
            <Button.Ghost size="sm" onClick={() => setIsPreviewing(true)}>
              {t('form.builder.settings.embedLoadPreview')}
            </Button.Ghost>
          </div>
        ))}
    </Block>
  )
}
