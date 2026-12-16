import { FormRenderer, getSwitcherLanguages } from '@heyform-inc/form-renderer'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { getInitialFormLanguage } from '../../Render/utils/brower-language'
import { getFilteredFields } from '../utils'
import { cn } from '@/utils'

import { Modal, Select, Tabs } from '@/components'
import { FORM_LANGUAGE_OPTIONS } from '@/consts'
import { useFormStore, useModal, useWorkspaceStore } from '@/store'

import { useStoreContext } from '../store'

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
  const { payload } = useModal<{ locale?: string }>('PreviewModal')
  const [platform, setPlatform] = useState(inline ? 'desktop' : 'mobile')
  const [requestedLocale, setRequestedLocale] = useState(inline ? state.locale : payload?.locale)
  const locale = getInitialFormLanguage(rawForm?.settings, requestedLocale) || 'en'
  const languageOptions = getSwitcherLanguages(rawForm?.settings).map(value => {
    const option = FORM_LANGUAGE_OPTIONS.find(language => language.value === value)
    return {
      value,
      label: option ? t(option.translated) : value
    }
  })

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
    : undefined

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
    <div
      className={cn(
        'builder-preview-modal flex h-full w-full flex-col overflow-hidden px-2 pb-2',
        inline && 'max-lg:hidden'
      )}
    >
      <div
        className="flex h-14 shrink-0 items-center justify-center gap-2 px-10"
        onKeyDown={event => event.stopPropagation()}
      >
        <Tabs.SegmentedControl
          className="hidden sm:flex [&_[data-slot=nav]]:h-9 [&_[data-slot=tablist]_button]:py-0.5"
          tabs={tabs}
          defaultTab={platform}
          onChange={setPlatform}
        />
        <Select
          className="h-9 max-w-full sm:max-w-48"
          aria-label={t('workspace.sidebar.language')}
          value={locale}
          options={languageOptions}
          disabled={languageOptions.length === 1}
          contentProps={{ position: 'popper', align: 'start' }}
          onChange={setRequestedLocale}
        />
      </div>

      <div className="builder-preview-surface bg-foreground lg:ring-primary/5 h-[calc(100%-4rem)] overflow-hidden lg:rounded-lg lg:shadow-sm lg:ring-1">
        <div className={cn('form-preview relative h-full w-full', `form-preview-${platform}`)}>
          {/* Regression guard: renderer must be scoped to this viewport, never to window dimensions. */}
          <div className="form-preview-viewport" data-slot="preview-viewport">
            <div className="form-preview-renderer" data-slot="preview-renderer">
              <FormRenderer
                key={rendererKey}
                initialFieldId={initialFieldId}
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
