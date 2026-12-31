import { EndingEmbed } from '@heyform-inc/form-renderer'
import type { FC } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { getEmbedUrl } from '@heyform-inc/answer-utils'

import { Button } from '@/components'

import type { BlockProps } from './Block'
import { Block } from './Block'

export const ThankYou: FC<BlockProps> = ({ field, locale, ...restProps }) => {
  const { t } = useTranslation()
  const { enableEmbedUrl, embedUrl } = field.properties || {}
  // Each URL loads only when asked, so typing one doesn't open every half-typed address
  const [previewUrl, setPreviewUrl] = useState<string>()

  return (
    <Block
      className="heyform-thank-you heyform-empty-state"
      field={field}
      locale={locale}
      {...restProps}
    >
      {enableEmbedUrl &&
        getEmbedUrl(embedUrl, window.location.hostname) &&
        (previewUrl === embedUrl ? (
          <EndingEmbed field={field} title={t('form.builder.settings.embedPreview')} />
        ) : (
          <div className="border-input mt-6 flex justify-center rounded-lg border border-dashed p-6">
            <Button.Ghost size="sm" onClick={() => setPreviewUrl(embedUrl)}>
              {t('form.builder.settings.embedLoadPreview')}
            </Button.Ghost>
          </div>
        ))}
    </Block>
  )
}
