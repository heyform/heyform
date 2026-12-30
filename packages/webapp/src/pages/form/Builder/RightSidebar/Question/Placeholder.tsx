import { FieldKindEnum, INPUT_FIELD_KINDS } from '@heyform-inc/shared-types-enums'
import { startTransition, useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { MAX_PLACEHOLDER_LENGTH } from '@heyform-inc/answer-utils'

import { Input } from '@/components'

import { useStoreContext } from '../../store'
import { RequiredSettingsProps } from './Required'

export default function Placeholder({ field }: RequiredSettingsProps) {
  const { t } = useTranslation()
  const { state, dispatch } = useStoreContext()

  const handleChange = useCallback(
    (value: string) => {
      startTransition(() => {
        dispatch({
          type: 'updateField',
          payload: {
            id: field.id,
            updates: {
              properties: {
                ...field.properties,
                placeholder: value || undefined
              }
            }
          }
        })
      })
    },
    [dispatch, field.id, field.properties]
  )

  // What respondents see when this is left empty
  function getDefault() {
    switch (field.kind) {
      case FieldKindEnum.EMAIL:
        return 'email@example.com'

      case FieldKindEnum.URL:
        return 'https://example.com'

      default:
        return t('Your answer goes here', { lng: state.locale })
    }
  }

  if (!INPUT_FIELD_KINDS.includes(field.kind)) {
    return null
  }

  return (
    <div className="space-y-1">
      <label className="text-sm/6" htmlFor="question-placeholder">
        {t('form.builder.settings.placeholder')}
      </label>

      <Input
        id="question-placeholder"
        placeholder={getDefault()}
        maxLength={MAX_PLACEHOLDER_LENGTH}
        value={field.properties?.placeholder}
        onChange={handleChange}
      />
    </div>
  )
}
