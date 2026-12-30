import { FormRenderer } from '@heyform-inc/form-renderer'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { getInitialFormLanguage } from '../../Render/utils/brower-language'
import { getFilteredFields } from '../utils'
import { cn } from '@/utils'

import { Modal, Tabs } from '@/components'
import { useFormStore, useModal, useWorkspaceStore } from '@/store'

import { useStoreContext } from '../store'
import { QuestionSidebar } from './QuestionSidebar'

export function BuilderPreview({
  inline = false,
  initialFieldId
}: {
  inline?: boolean
  initialFieldId?: string
}) {
  const { t } = useTranslation()

  const { form: rawForm, themeSettings } = useFormStore()
  const { workspace } = useWorkspaceStore()
  const removeBranding = workspace?.removeBranding
  const { state } = useStoreContext()
  const { isOpen, payload } = useModal<{ locale?: string }>('PreviewModal')
  const [platform, setPlatform] = useState('mobile')
  const [requestedLocale, setRequestedLocale] = useState(inline ? state.locale : payload?.locale)
  const [selectedFieldId, setSelectedFieldId] = useState<string | undefined>(
    inline ? initialFieldId : (initialFieldId ?? state.currentField?.id)
  )
  const [jumpCount, setJumpCount] = useState(0)
  const locale = getInitialFormLanguage(rawForm?.settings, requestedLocale) || 'en'

  useEffect(() => {
    if (!inline && isOpen) {
      setSelectedFieldId(initialFieldId ?? state.currentField?.id)
      setJumpCount(count => count + 1)
    }
  }, [inline, isOpen, initialFieldId, state.currentField?.id])

  const activeFieldId = inline ? initialFieldId : selectedFieldId

  const handleSelectField = useCallback((fieldId: string) => {
    setSelectedFieldId(fieldId)
    setJumpCount(count => count + 1)
  }, [])

  useEffect(() => {
    if (!inline) return

    const desktop = window.matchMedia('(min-width: 1024px)')
    const onChange = () => {
      if (!desktop.matches) setPlatform('mobile')
    }
    desktop.addEventListener('change', onChange)
    return () => desktop.removeEventListener('change', onChange)
  }, [inline])

  const form: any = useMemo(
    () => ({
      ...rawForm,
      themeSettings,
      fields: getFilteredFields(state.fields).fields,
      logics: state.logics,
      variables: state.variables,
      settings: {
        ...rawForm?.settings,
        // The workspace's setting, which the server adds to a published form
        removeBranding
      }
    }),
    [rawForm, themeSettings, state.fields, state.logics, state.variables, removeBranding]
  )

  // The renderer reads settings only at mount. Keep the selected device and language.
  const settings = rawForm?.settings
  const rendererKey = inline
    ? JSON.stringify([
        initialFieldId,
        settings?.enableProgress,
        settings?.enableQuestionList,
        settings?.enableNavigationArrows,
        settings?.enableAutoAdvance,
        settings?.enableLanguageSwitcher,
        settings?.enableSubmitButtonText,
        settings?.submitButtonText
      ])
    : JSON.stringify([activeFieldId, jumpCount])

  const tabs = useMemo(
    () => [
      {
        value: 'desktop',
        label: t('form.builder.preview.desktop')
      },
      {
        value: 'mobile',
        label: t('form.builder.preview.mobile')
      }
    ],
    [t]
  )

  return (
    <div className="flex h-full w-full overflow-hidden">
      {!inline && (
        <QuestionSidebar selectedFieldId={activeFieldId} onSelect={handleSelectField} />
      )}

      <div className="builder-preview-modal flex min-w-0 flex-1 flex-col overflow-hidden px-2 pb-2">
        <div
          className="flex h-14 shrink-0 items-center justify-center px-10"
          onKeyDown={event => event.stopPropagation()}
        >
          <Tabs.SegmentedControl
            className="hidden sm:flex [&_[data-slot=nav]]:h-9 [&_[data-slot=tablist]_button]:py-0.5"
            tabs={tabs}
            value={platform}
            onChange={setPlatform}
          />
        </div>

        <div
          className={cn(
            'builder-preview-surface h-[calc(100%-4rem)] overflow-hidden',
            platform === 'desktop' &&
              'bg-foreground lg:ring-primary/5 lg:rounded-lg lg:shadow-sm lg:ring-1'
          )}
        >
          <div className={cn('form-preview relative h-full w-full', `form-preview-${platform}`)}>
            {/* Regression guard: renderer must be scoped to this viewport, never to window dimensions. */}
            <div className="form-preview-viewport" data-slot="preview-viewport">
              <div className="form-preview-renderer" data-slot="preview-renderer">
                <FormRenderer
                  key={rendererKey}
                  initialFieldId={activeFieldId}
                  preventFocusSteal={inline}
                  form={form}
                  autoSave={false}
                  query={{}}
                  locale={locale}
                  onLocaleChange={setRequestedLocale}
                  alwaysShowNextButton={!form?.settings?.enableAutoAdvance}
                  enableQuestionList={form?.settings?.enableQuestionList}
                  enableNavigationArrows={form?.settings?.enableNavigationArrows}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function PreviewModal() {
  const { isOpen, onOpenChange } = useModal('PreviewModal')

  return (
    <Modal
      open={isOpen}
      overlayProps={{
        className: 'bg-transparent'
      }}
      contentProps={{
        className:
          'max-w-screen max-h-screen !overflow-hidden w-screen h-screen bg-foreground p-0 bg-background focus:outline-none focus-visible:outline-none'
      }}
      onOpenChange={onOpenChange}
    >
      <BuilderPreview />
    </Modal>
  )
}
