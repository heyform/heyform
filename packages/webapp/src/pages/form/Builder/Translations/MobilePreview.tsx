import { FormRenderer } from '@heyform-inc/form-renderer'
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { getFilteredFields } from '../utils'
import {
  CLOSED_FORM_TRANSLATION_KEYS,
  FORM_TRANSLATION_ID,
  flattenFields
} from '@heyform-inc/answer-utils'

import { Select } from '@/components'
import { useFormStore, useWorkspaceStore } from '@/store'

import { useStoreContext } from '../store'

export function MobilePreview({
  language,
  languages,
  onLanguageChange,
  fieldId,
  textKey
}: {
  language: string
  languages: Array<{ value: string; label: string }>
  onLanguageChange: (language: string) => void
  fieldId?: string
  // The key of the text being edited, which picks what the form's own texts preview on
  textKey?: string
}) {
  const { t } = useTranslation()
  const { form, themeSettings } = useFormStore()
  const { workspace } = useWorkspaceStore()
  const removeBranding = workspace?.removeBranding
  const { state } = useStoreContext()
  const fields = useMemo(() => getFilteredFields(state.fields).fields, [state.fields])
  const data = useMemo(() => {
    if (!form) return
    const isFormText = fieldId === FORM_TRANSLATION_ID
    const closed =
      isFormText && (CLOSED_FORM_TRANSLATION_KEYS as readonly string[]).includes(textKey!)
    // The submit button shows on the last question
    const lastQuestion = flattenFields(fields)
      .filter(
        field => field.kind !== FieldKindEnum.WELCOME && field.kind !== FieldKindEnum.THANK_YOU
      )
      .at(-1)

    return {
      language,
      fieldId: isFormText && !closed ? lastQuestion?.id : fieldId,
      form: {
        ...form,
        themeSettings,
        fields: closed ? [] : fields,
        logics: state.logics,
        variables: state.variables,
        settings: {
          ...form.settings,
          ...(closed && { active: false, enableClosedMessage: true }),
          enableLanguageSwitcher: false,
          // The workspace's setting, which the server adds to a published form
          removeBranding
        }
      }
    }
  }, [
    form,
    themeSettings,
    fields,
    state.logics,
    state.variables,
    language,
    fieldId,
    textKey,
    removeBranding
  ])

  // The renderer reads its props when it mounts, so mount it again for each change.
  const [preview, setPreview] = useState({ data, key: 0 })
  if (preview.data !== data) {
    setPreview({ data, key: preview.key + 1 })
  }

  return (
    <aside className="bg-background border-accent-light flex min-h-0 w-full flex-col md:w-[min(40%,25rem)] md:border-s">
      <div
        className="bg-foreground border-accent-light flex min-h-12 items-center justify-between gap-2 border-b px-4 text-sm"
        onKeyDown={event => event.stopPropagation()}
      >
        <h2 className="font-medium">{t<string>('form.builder.translations.preview')}</h2>
        <Select
          aria-label={t('form.builder.translations.preview')}
          value={language}
          options={languages}
          onChange={onLanguageChange}
        />
      </div>
      <div className="form-preview form-preview-mobile min-h-0 flex-1 p-3">
        <div className="form-preview-viewport">
          <div className="form-preview-renderer">
            {data && (
              <FormRenderer
                key={preview.key}
                form={data.form}
                locale={data.language}
                initialFieldId={data.fieldId}
                alwaysShowNextButton
                preventFocusSteal
              />
            )}
          </div>
        </div>
      </div>
    </aside>
  )
}
