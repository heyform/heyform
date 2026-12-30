import { TextValidationTypeEnum } from '@heyform-inc/shared-types-enums'
import { startTransition, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import {
  MAX_ERROR_MESSAGE_LENGTH,
  MAX_REGEX_PATTERN_LENGTH,
  isValidRegex
} from '@heyform-inc/answer-utils'

import { Input, Select } from '@/components'

import { useStoreContext } from '../../store'
import { RequiredSettingsProps } from './Required'

const VALIDATION_OPTIONS = [
  TextValidationTypeEnum.NONE,
  TextValidationTypeEnum.NUMERIC,
  TextValidationTypeEnum.ALPHA,
  TextValidationTypeEnum.ALPHANUMERIC,
  TextValidationTypeEnum.IP,
  TextValidationTypeEnum.IPV4,
  TextValidationTypeEnum.IPV6,
  TextValidationTypeEnum.FQDN,
  TextValidationTypeEnum.UUID,
  TextValidationTypeEnum.REGEX
]

export default function ShortText({ field }: RequiredSettingsProps) {
  const { t } = useTranslation()
  const { dispatch } = useStoreContext()

  const rule = field.validations?.rule || TextValidationTypeEnum.NONE
  const pattern = field.validations?.pattern || ''
  const errorMessage = field.validations?.errorMessage || ''

  const options = useMemo(
    () =>
      VALIDATION_OPTIONS.map(value => ({
        value,
        label: t(`form.builder.settings.shortText.rules.${value}`)
      })),
    [t]
  )

  const handleRuleChange = useCallback(
    (nextRule: TextValidationTypeEnum) => {
      startTransition(() => {
        dispatch({
          type: 'updateField',
          payload: {
            id: field.id,
            updates: {
              validations: {
                ...field.validations,
                rule: nextRule === TextValidationTypeEnum.NONE ? undefined : nextRule,
                pattern: undefined,
                errorMessage: undefined
              }
            }
          }
        })
      })
    },
    [dispatch, field.id, field.validations]
  )

  const handleValidationChange = useCallback(
    (key: 'pattern' | 'errorMessage', value: string) => {
      startTransition(() => {
        dispatch({
          type: 'updateField',
          payload: {
            id: field.id,
            updates: {
              validations: {
                ...field.validations,
                [key]: value || undefined
              }
            }
          }
        })
      })
    },
    [dispatch, field.id, field.validations]
  )

  const isPatternInvalid =
    rule === TextValidationTypeEnum.REGEX && pattern.length > 0 && !isValidRegex(pattern)

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <label className="text-sm/6" htmlFor="#">
          {t('form.builder.settings.shortText.validation')}
        </label>

        <Select
          className="w-full"
          options={options}
          value={rule}
          onChange={value => handleRuleChange(value as TextValidationTypeEnum)}
        />
      </div>

      {rule === TextValidationTypeEnum.REGEX && (
        <div className="space-y-1">
          <label className="text-sm/6" htmlFor="#">
            {t('form.builder.settings.shortText.pattern')}
          </label>

          <Input
            placeholder={t('form.builder.settings.shortText.patternPlaceholder')}
            maxLength={MAX_REGEX_PATTERN_LENGTH}
            hasError={isPatternInvalid}
            value={pattern}
            onChange={value => handleValidationChange('pattern', String(value || ''))}
          />

          <p className="text-secondary text-xs">
            {t('form.builder.settings.shortText.patternHint')}
          </p>

          {isPatternInvalid && (
            <p className="text-error text-xs">
              {t('form.builder.settings.shortText.invalidRegex')}
            </p>
          )}
        </div>
      )}

      {rule !== TextValidationTypeEnum.NONE && (
        <div className="space-y-1">
          <label className="text-sm/6" htmlFor="#">
            {t('form.builder.settings.shortText.errorMessage')}
          </label>

          <Input
            placeholder={t('form.builder.settings.shortText.errorMessagePlaceholder')}
            maxLength={MAX_ERROR_MESSAGE_LENGTH}
            value={errorMessage}
            onChange={value => handleValidationChange('errorMessage', String(value || ''))}
          />
        </div>
      )}
    </div>
  )
}
