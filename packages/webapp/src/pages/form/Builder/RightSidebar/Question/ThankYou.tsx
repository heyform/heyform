import { EMBED_DEFAULT_HEIGHT } from '@heyform-inc/form-renderer'
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { startTransition, useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { Input, Slider, Switch } from '@/components'

import { useStoreContext } from '../../store'
import { RequiredSettingsProps } from './Required'

const EMBED_SLIDER_MIN = 100
const EMBED_SLIDER_MAX = 1200

// Sites hand out embed code rather than a URL, so a pasted <iframe> keeps only the page it loads
export function getPastedEmbedUrl(value: string): string {
  const src = value.match(/<iframe\b[^>]*?\ssrc\s*=\s*(["'])(.*?)\1/is)?.[2]

  return src ? src.replace(/&amp;/g, '&').trim() : value
}

function EmbedHeight({ value, onChange }: { value?: number; onChange: (value: number) => void }) {
  const { t } = useTranslation()
  const height = value || EMBED_DEFAULT_HEIGHT

  return (
    <div>
      <div className="flex items-center justify-between text-sm/6">
        <span>{t('form.builder.settings.embedHeight')}</span>
        <span className="text-secondary">{height}px</span>
      </div>
      <Slider
        min={EMBED_SLIDER_MIN}
        max={EMBED_SLIDER_MAX}
        step={10}
        value={height}
        onChange={onChange}
      />
    </div>
  )
}

export default function ThankYou({ field }: RequiredSettingsProps) {
  const { t } = useTranslation()
  const { state, dispatch } = useStoreContext()
  const isFirstEnding = state.fields.find(f => f.kind === FieldKindEnum.THANK_YOU)?.id === field.id

  const handleChange = useCallback(
    (key: string, value: any) => {
      startTransition(() => {
        dispatch({
          type: 'updateField',
          payload: {
            id: field.id,
            updates: {
              properties: {
                ...field.properties,
                [key]: value
              }
            }
          }
        })
      })
    },
    [dispatch, field]
  )

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label className="text-sm/6" htmlFor="#">
            {t('form.builder.settings.discardSubmission')}
          </label>

          <Switch
            value={field.properties?.discardSubmission}
            onChange={value => handleChange('discardSubmission', value)}
          />
        </div>

        <p className="text-secondary text-xs">
          {t('form.builder.settings.discardSubmissionDescription')}
        </p>

        {field.properties?.discardSubmission && isFirstEnding && (
          <p className="text-error text-xs">
            {t('form.builder.settings.discardSubmissionFirstEnding')}
          </p>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label className="text-sm/6" htmlFor="#">
            {t('form.builder.settings.redirect')}
          </label>

          <Switch
            value={field.properties?.redirectOnCompletion}
            onChange={value => handleChange('redirectOnCompletion', value)}
          />
        </div>

        {field.properties?.redirectOnCompletion && (
          <>
            <Input
              placeholder="https://example.com"
              type="url"
              value={field.properties?.redirectUrl}
              onChange={value => handleChange('redirectUrl', value)}
            />

            <Input
              className="mt-2"
              trailing={t('form.share.embed.secondsDelay')}
              type="number"
              defaultValue={0}
              min={0}
              value={field.properties?.redirectDelay || 0}
              onChange={value => handleChange('redirectDelay', value)}
            />
          </>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label className="text-sm/6" htmlFor="#">
            {t('form.builder.settings.embedUrl')}
          </label>

          <Switch
            value={field.properties?.enableEmbedUrl}
            onChange={value => handleChange('enableEmbedUrl', value)}
          />
        </div>

        <p className="text-secondary text-xs">{t('form.builder.settings.embedUrlDescription')}</p>

        {field.properties?.enableEmbedUrl && (
          <div className="space-y-2 pt-1">
            <Input
              placeholder="https://example.com"
              type="url"
              value={field.properties?.embedUrl}
              onChange={value => handleChange('embedUrl', getPastedEmbedUrl(value))}
            />

            <EmbedHeight
              value={field.properties?.embedUrlHeight}
              onChange={value => handleChange('embedUrlHeight', value)}
            />
          </div>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label className="text-sm/6" htmlFor="#">
            {t('form.builder.settings.embedHtml')}
          </label>

          <Switch
            value={field.properties?.enableEmbedHtml}
            onChange={value => handleChange('enableEmbedHtml', value)}
          />
        </div>

        <p className="text-secondary text-xs">{t('form.builder.settings.embedHtmlDescription')}</p>

        {field.properties?.enableEmbedHtml && (
          <div className="space-y-2 pt-1">
            <Input.TextArea
              className="[&_textarea]:font-mono [&_textarea]:text-xs"
              placeholder="<div>...</div>"
              rows={8}
              spellCheck={false}
              value={field.properties?.embedHtml}
              onChange={value => handleChange('embedHtml', value)}
            />

            <div className="flex items-center justify-between">
              <label className="text-sm/6" htmlFor="#">
                {t('form.builder.settings.embedFitContent')}
              </label>

              <Switch
                value={!field.properties?.embedHtmlHeight}
                onChange={value =>
                  handleChange('embedHtmlHeight', value ? undefined : EMBED_DEFAULT_HEIGHT)
                }
              />
            </div>

            {!!field.properties?.embedHtmlHeight && (
              <EmbedHeight
                value={field.properties.embedHtmlHeight}
                onChange={value => handleChange('embedHtmlHeight', value)}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
