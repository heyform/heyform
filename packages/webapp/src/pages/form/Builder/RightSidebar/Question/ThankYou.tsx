import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { startTransition, useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { Input, Switch } from '@/components'

import { useStoreContext } from '../../store'
import { RequiredSettingsProps } from './Required'
import { AdvancedSection } from './Section'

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

export function ThankYouGeneral({ field }: RequiredSettingsProps) {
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
