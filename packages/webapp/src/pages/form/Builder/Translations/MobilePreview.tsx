import { FormRenderer, type FormRendererProps, insertWebFont } from '@heyform-inc/form-renderer'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { getFilteredFields, insertThemeStyle } from '../utils'
import { FORM_TRANSLATION_ID } from '@heyform-inc/answer-utils'

import { Select } from '@/components'
import { useFormStore } from '@/store'

import { useStoreContext } from '../store'

export const TRANSLATION_PREVIEW_PATH = '/builder/translation-preview'
const READY = 'heyform.translation-preview.ready'
const UPDATE = 'heyform.translation-preview.update'

interface PreviewData {
  form: FormRendererProps['form']
  language: string
  fieldId?: string
}

export function MobilePreview({
  language,
  languages,
  onLanguageChange,
  fieldId
}: {
  language: string
  languages: Array<{ value: string; label: string }>
  onLanguageChange: (language: string) => void
  fieldId?: string
}) {
  const { t } = useTranslation()
  const frame = useRef<HTMLIFrameElement>(null)
  const { form, themeSettings } = useFormStore()
  const { state } = useStoreContext()
  const fields = useMemo(() => getFilteredFields(state.fields).fields, [state.fields])
  const data = useMemo((): PreviewData | undefined => {
    if (!form) return
    const closed = fieldId === FORM_TRANSLATION_ID
    return {
      language,
      fieldId,
      form: {
        ...form,
        themeSettings,
        fields: closed ? [] : fields,
        logics: state.logics,
        variables: state.variables,
        settings: {
          ...form.settings,
          ...(closed && { active: false, enableClosedMessage: true }),
          enableLanguageSwitcher: false
        }
      }
    }
  }, [form, themeSettings, fields, state.logics, state.variables, language, fieldId])

  useEffect(() => {
    const target = frame.current?.contentWindow
    const send = () => {
      if (data && frame.current?.contentDocument?.location.pathname === TRANSLATION_PREVIEW_PATH) {
        target?.postMessage({ type: UPDATE, data }, window.location.origin)
      }
    }
    function onReady(event: MessageEvent) {
      if (
        event.source === target &&
        event.origin === window.location.origin &&
        event.data === READY
      ) {
        send()
      }
    }
    window.addEventListener('message', onReady)
    send()
    return () => window.removeEventListener('message', onReady)
  }, [data])

  return (
    <aside className="bg-background border-accent-light flex min-h-0 w-full flex-col md:w-[min(40%,25rem)] md:border-l">
      <div className="bg-foreground border-accent-light flex min-h-12 items-center justify-between gap-2 border-b px-4 text-sm">
        <h2 className="font-medium">{t<string>('form.builder.translations.preview')}</h2>
        <Select
          aria-label={t('form.builder.translations.preview')}
          value={language}
          options={languages}
          onChange={onLanguageChange}
        />
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        <iframe
          ref={frame}
          title={t('form.builder.preview.mobile')}
          src={TRANSLATION_PREVIEW_PATH}
          className="bg-foreground ring-accent h-full max-h-[46rem] w-full max-w-[22.5rem] rounded-xl ring-1"
        />
      </div>
    </aside>
  )
}

// Run the respondent renderer in its own viewport so its media queries and keyboard
// shortcuts behave like a phone without affecting the translation editor.
export function TranslationPreviewFrame() {
  const [snapshot, setSnapshot] = useState<{ data: PreviewData; version: number }>()

  useEffect(() => {
    if (window.parent === window) return
    function onUpdate(event: MessageEvent) {
      if (
        event.source !== window.parent ||
        event.origin !== window.location.origin ||
        event.data?.type !== UPDATE
      ) {
        return
      }
      setSnapshot(previous => ({ data: event.data.data, version: (previous?.version ?? 0) + 1 }))
    }
    window.addEventListener('message', onUpdate)
    window.parent.postMessage(READY, window.location.origin)
    return () => window.removeEventListener('message', onUpdate)
  }, [])

  const theme = snapshot?.data.form.themeSettings?.theme
  useEffect(() => {
    insertThemeStyle(theme)
    insertWebFont(theme?.fontFamily)
  }, [theme])

  if (!snapshot) return null
  const { form, language, fieldId } = snapshot.data
  return (
    <div id="heyform-render-root">
      <FormRenderer
        key={snapshot.version}
        form={form}
        locale={language}
        initialFieldId={fieldId}
        alwaysShowNextButton
      />
    </div>
  )
}
