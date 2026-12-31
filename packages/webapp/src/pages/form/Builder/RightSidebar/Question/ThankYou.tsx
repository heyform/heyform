import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { startTransition, useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { EMBED_MAX_HEIGHT, EMBED_MIN_HEIGHT, getEmbedHeight } from '@heyform-inc/answer-utils'

import { Input, Slider, Switch } from '@/components'

import { useStoreContext } from '../../store'
import { RequiredSettingsProps } from './Required'
import { AdvancedSection } from './Section'

// Sites hand out embed code rather than a URL, so a pasted <iframe> keeps only the page it loads.
// Reads the start tag's attributes, skipping quoted values, without parsing the paste as HTML.
export function getPastedEmbedUrl(value: string): string {
  const start = value.search(/<iframe\b/i)
  if (start < 0) return value

  const isSpace = (char?: string) => char !== undefined && /\s/.test(char)
  let i = start + '<iframe'.length

  while (i < value.length && value[i] !== '>') {
    const from = i
    while (isSpace(value[i]) || value[i] === '/') i++

    let name = ''
    while (i < value.length && !/[\s/>=]/.test(value[i])) name += value[i++]
    while (isSpace(value[i])) i++

    let attribute = ''
    if (value[i] === '=') {
      i++
      while (isSpace(value[i])) i++
      const quote = value[i]
      if (quote === '"' || quote === "'") {
        const end = value.indexOf(quote, i + 1)
        if (end < 0) return value
        attribute = value.slice(i + 1, end)
        i = end + 1
      } else {
        while (i < value.length && !/[\s>]/.test(value[i])) attribute += value[i++]
      }
    }

    if (name.toLowerCase() === 'src') return attribute.replace(/&amp;/g, '&').trim() || value
    if (i === from) i++
  }

  return value
}

function useThankYouUpdater(field: RequiredSettingsProps['field']) {
  const { dispatch } = useStoreContext()

  return useCallback(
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
}

function Redirect({ field }: RequiredSettingsProps) {
  const { t } = useTranslation()
  const handleChange = useThankYouUpdater(field)

  return (
    <div className="space-y-2">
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
            className="[&_input]:py-1.5 sm:[&_input]:py-1"
            placeholder="https://example.com"
            type="url"
            value={field.properties?.redirectUrl}
            onChange={value => handleChange('redirectUrl', value)}
          />

          <Input
            className="[&_input]:py-1.5 sm:[&_input]:py-1"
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
  )
}

function EmbedWebsite({ field }: RequiredSettingsProps) {
  const { t } = useTranslation()
  const handleChange = useThankYouUpdater(field)
  const { enableEmbedUrl, embedUrl, embedUrlHeight } = field.properties || {}
  const height = getEmbedHeight(embedUrlHeight)

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-sm/6" htmlFor="#">
          {t('form.builder.settings.embedUrl')}
        </label>

        <Switch
          value={enableEmbedUrl}
          aria-label={String(t('form.builder.settings.embedUrl'))}
          onChange={value => handleChange('enableEmbedUrl', value)}
        />
      </div>

      <p className="text-secondary text-xs/5">{t('form.builder.settings.embedUrlDescription')}</p>

      {enableEmbedUrl && (
        <>
          <Input
            className="[&_input]:py-1.5 sm:[&_input]:py-1"
            placeholder="https://example.com"
            type="url"
            value={embedUrl}
            onChange={value => handleChange('embedUrl', getPastedEmbedUrl(value))}
          />

          <div className="flex items-center justify-between text-sm/6">
            <span>{t('form.builder.settings.embedHeight')}</span>
            <span className="text-secondary">{height}px</span>
          </div>

          <Slider
            min={EMBED_MIN_HEIGHT}
            max={EMBED_MAX_HEIGHT}
            step={10}
            value={height}
            onChange={value => handleChange('embedUrlHeight', value)}
          />
        </>
      )}
    </div>
  )
}

export function ThankYouGeneral({ field }: RequiredSettingsProps) {
  return (
    <>
      <Redirect field={field} />
      <EmbedWebsite field={field} />
    </>
  )
}

export function ThankYouAdvanced({ field }: RequiredSettingsProps) {
  const { t } = useTranslation()
  const { state } = useStoreContext()
  const handleChange = useThankYouUpdater(field)
  const isFirstEnding = state.fields.find(f => f.kind === FieldKindEnum.THANK_YOU)?.id === field.id
  const discard = !!field.properties?.discardSubmission

  return (
    <AdvancedSection
      title={String(t('form.builder.settings.groups.advanced'))}
      activeCount={discard ? 1 : 0}
      defaultOpen={discard}
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-sm/6" htmlFor="#">
            {t('form.builder.settings.discardSubmission')}
          </label>

          <Switch
            value={discard}
            aria-label={String(t('form.builder.settings.discardSubmission'))}
            onChange={value => handleChange('discardSubmission', value)}
          />
        </div>

        <p className="text-secondary text-xs/5">
          {t('form.builder.settings.discardSubmissionDescription')}
        </p>

        {discard && isFirstEnding && (
          <p className="text-error text-xs/5">
            {t('form.builder.settings.discardSubmissionFirstEnding')}
          </p>
        )}
      </div>
    </AdvancedSection>
  )
}

export default function ThankYou({ field }: RequiredSettingsProps) {
  return (
    <div className="space-y-4">
      <ThankYouGeneral field={field} />
      <ThankYouAdvanced field={field} />
    </div>
  )
}
