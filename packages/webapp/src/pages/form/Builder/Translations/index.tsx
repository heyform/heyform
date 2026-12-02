import type { FormSettings } from '@heyform-inc/shared-types-enums'
import { IconChevronDown, IconFileSpreadsheet, IconPlus, IconSparkles } from '@tabler/icons-react'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { type TranslationRow, getTranslationSections, setTranslationValue } from './utils'
import { FormService } from '@/services'

import { Button, Dropdown, Modal, Select, useToast } from '@/components'
import { FORM_LANGUAGE_OPTIONS } from '@/consts'
import { useFormStore } from '@/store'

import { useStoreContext, useTrackBuilderSave } from '../store'
import { MobilePreview } from './MobilePreview'
import { TranslationTable } from './TranslationTable'
import { TranslationCSVError, readTranslationCSV, toTranslationCSV } from './csv'
import type { useTranslationRefresh } from './useTranslationRefresh'

// The most strings the server takes in one save
const IMPORT_BATCH_SIZE = 500

export default function BuilderTranslations({
  isAutoTranslating,
  startAutoTranslate,
  refreshAddedLanguage
}: ReturnType<typeof useTranslationRefresh>) {
  const { t } = useTranslation()
  const toast = useToast()
  const { state } = useStoreContext()
  const trackSave = useTrackBuilderSave()
  const [preview, setPreview] = useState<{ language: string; fieldId?: string }>()
  const { form, updateForm, updateSettings } = useFormStore()

  const source = form?.settings?.sourceLanguage || form?.settings?.locale || 'en'
  const [chosenSource, setChosenSource] = useState<string | null>(null)
  const languages = useMemo(
    () => (form?.settings?.languages || []).filter(language => language !== source),
    [form?.settings?.languages, source]
  )
  const [updatingLanguages, setUpdatingLanguages] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [isImporting, setIsImporting] = useState(false)

  const columns = useMemo(
    () =>
      [source, ...languages].map(language => {
        const option = FORM_LANGUAGE_OPTIONS.find(l => l.value === language)
        const label =
          language === 'en' ? 'English' : option ? t(option.translated, { lng: 'en' }) : language
        return {
          language,
          label,
          title: option ? t<string>(option.translated) : language,
          sections: getTranslationSections(
            state.fields,
            form?.settings,
            form?.translations?.[language]
          )
        }
      }),
    [source, languages, state.fields, form?.settings, form?.translations, t]
  )
  const defaultLanguage =
    columns.find(c => c.language === form?.settings?.defaultLanguage)?.language ?? source

  const previewColumn =
    columns.find(column => column.language === preview?.language) ??
    columns.find(column => column.language === defaultLanguage)!

  const languageOptions = useMemo(
    () =>
      FORM_LANGUAGE_OPTIONS.map(l => ({
        value: l.value,
        label: t<string>(l.translated),
        englishName: t<string>(l.translated, { lng: 'en' })
      })).sort((a, b) => a.englishName.localeCompare(b.englishName, 'en')),
    [t]
  )
  const addableLanguages = languageOptions.filter(
    l => l.value !== source && !languages.includes(l.value)
  )

  function showError(err: Any) {
    toast({
      title: t<string>('components.error.title'),
      message: err?.message
    })
  }

  const hasMissing = columns
    .slice(1)
    .some(column =>
      column.sections.some(section => section.rows.some(row => row.status === 'missing'))
    )

  async function saveLanguageSettings(settings: Partial<FormSettings>) {
    setUpdatingLanguages(true)
    try {
      const saved = await trackSave(() => FormService.update(form!.id, settings))
      if (!saved) throw new Error(t('components.error.title'))
      const current = useFormStore.getState().form
      if (!current || current.id !== form?.id) return false
      if (settings.sourceLanguage) {
        const targets = (current.settings?.languages || []).filter(
          l => l !== settings.sourceLanguage
        )
        const previousDefault = current.settings?.defaultLanguage
        updateSettings({
          ...settings,
          languages: targets,
          defaultLanguage:
            previousDefault && targets.includes(previousDefault)
              ? previousDefault
              : settings.sourceLanguage
        })
      } else {
        updateSettings(settings)
      }
      return true
    } catch (err) {
      showError(err)
      return false
    } finally {
      setUpdatingLanguages(false)
    }
  }

  async function handleAddLanguage(language: string) {
    if (await saveLanguageSettings({ languages: [...languages, language] })) {
      refreshAddedLanguage(language)
    }
  }

  function handleLanguageAction(action: string, language: string) {
    if (action === 'assign') {
      setChosenSource(source)
    } else if (action === 'default') {
      saveLanguageSettings({ defaultLanguage: language })
    } else if (action === 'remove') {
      saveLanguageSettings({
        languages: languages.filter(l => l !== language),
        ...(language === defaultLanguage && { defaultLanguage: source })
      })
    }
  }

  async function handleAutoTranslate() {
    try {
      await startAutoTranslate()
    } catch (err) {
      showError(err)
    }
  }

  async function handleSave(
    language: string,
    row: TranslationRow,
    value: string
  ): Promise<boolean> {
    try {
      await trackSave(() =>
        FormService.updateTranslations(form!.id, language, [
          { fieldId: row.id, key: row.key, itemId: row.itemId, value }
        ])
      )

      // Read the latest translations, since other rows may have saved meanwhile
      const latest = useFormStore.getState().form?.translations

      updateForm({
        translations: {
          ...latest,
          [language]: setTranslationValue(latest?.[language], row, value)
        }
      })

      return true
    } catch (err) {
      showError(err)
      return false
    }
  }

  function handleImportExport(value: string) {
    if (value === 'export') {
      const csv = toTranslationCSV(columns)
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')

      link.href = url
      link.download = `${form?.name || 'form'}-translations.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1_000)
    } else {
      fileRef.current?.click()
    }
  }

  // Apply each successful batch locally so a partial import can be retried.
  async function handleImportFile(file?: File) {
    if (!file) {
      return
    }

    setIsImporting(true)

    try {
      await trackSave(async () => {
        const { changes, unknown } = readTranslationCSV(await file.text(), columns)

        for (const language of languages) {
          const edits = changes.filter(change => change.language === language)
          for (let i = 0; i < edits.length; i += IMPORT_BATCH_SIZE) {
            const batch = edits.slice(i, i + IMPORT_BATCH_SIZE)
            await FormService.updateTranslations(
              form!.id,
              language,
              batch.map(({ row, value }) => ({
                fieldId: row.id,
                key: row.key,
                itemId: row.itemId,
                value
              }))
            )
            const latest = useFormStore.getState().form?.translations
            let entries = latest?.[language] ?? {}
            for (const { row, value } of batch) {
              entries = setTranslationValue(entries, row, value)
            }
            updateForm({ translations: { ...latest, [language]: entries } })
          }
        }

        toast({
          title:
            changes.length > 0
              ? t<string>('form.builder.translations.importDone', { count: changes.length })
              : t<string>('form.builder.translations.importNothing'),
          message:
            unknown > 0
              ? t<string>('form.builder.translations.importSkipped', { count: unknown })
              : undefined
        })
      })
    } catch (err) {
      showError(
        err instanceof TranslationCSVError
          ? { message: t('form.builder.translations.importInvalid') }
          : err
      )
    } finally {
      setIsImporting(false)

      if (fileRef.current) {
        fileRef.current.value = ''
      }
    }
  }

  const needsSource = !form?.settings?.sourceLanguage
  const sourceModal = (needsSource || chosenSource !== null) && (
    <Modal.Simple
      open
      isCloseButtonShow={!needsSource}
      loading={updatingLanguages}
      onOpenChange={open => {
        if (!open && !needsSource) setChosenSource(null)
      }}
      title={t<string>('form.builder.translations.setPrimaryLanguage')}
      contentProps={{
        'aria-label': t('form.builder.translations.setPrimaryLanguage'),
        onOpenAutoFocus: undefined,
        onEscapeKeyDown: event => {
          if (needsSource) event.preventDefault()
        },
        onInteractOutside: event => {
          if (needsSource) event.preventDefault()
        }
      }}
    >
      <Select.Native
        className="w-full"
        aria-label={t('workspace.sidebar.language')}
        options={[
          { value: '', label: t('form.builder.translations.selectLanguage'), disabled: true },
          ...languageOptions.filter(option => needsSource || !languages.includes(option.value))
        ]}
        value={chosenSource ?? ''}
        disabled={updatingLanguages}
        onChange={setChosenSource}
      />
      <Button
        className="mt-4"
        size="md"
        disabled={!chosenSource || (!needsSource && chosenSource === source) || updatingLanguages}
        loading={updatingLanguages}
        onClick={async () => {
          if (
            chosenSource &&
            (await saveLanguageSettings({ sourceLanguage: chosenSource, locale: chosenSource }))
          ) {
            setChosenSource(null)
            setPreview(current =>
              current?.language === source ? { ...current, language: chosenSource } : current
            )
          }
        }}
      >
        {t<string>('components.save')}
      </Button>
    </Modal.Simple>
  )

  if (needsSource) return sourceModal

  return (
    <div className="bg-foreground flex min-h-0 min-w-0 flex-1">
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col max-md:hidden"
        onKeyDown={event => {
          // The preview's shortcut keys listen on the document and skip only rich text, whose
          // mention menu also listens there
          if (!(event.target as HTMLElement).isContentEditable) event.stopPropagation()
        }}
      >
        <header className="border-accent-light flex flex-wrap items-center gap-2 border-b px-4 py-2">
          <h2 className="text-primary mr-auto text-sm font-medium">
            {t<string>('form.builder.translations.title')}
          </h2>
          <Button.Ghost
            size="sm"
            loading={isAutoTranslating}
            disabled={!hasMissing || isImporting}
            onClick={handleAutoTranslate}
          >
            <IconSparkles className="h-4 w-4" />
            {t<string>('form.builder.translations.autoTranslate')}
          </Button.Ghost>
          <Dropdown
            options={[
              { value: 'export', label: t('form.builder.translations.export') },
              {
                value: 'import',
                label: t('form.builder.translations.import'),
                disabled: !languages.length
              }
            ]}
            disabled={isImporting || !columns[0].sections.length}
            onClick={handleImportExport}
          >
            <Button.Ghost size="sm" loading={isImporting} disabled={!columns[0].sections.length}>
              <IconFileSpreadsheet className="h-4 w-4" />
              {t<string>('form.builder.translations.importExport')}
            </Button.Ghost>
          </Dropdown>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            data-testid="translations-import"
            onChange={event => handleImportFile(event.target.files?.[0])}
          />
          <Dropdown
            options={addableLanguages}
            disabled={updatingLanguages || !addableLanguages.length}
            onClick={handleAddLanguage}
          >
            <Button size="sm" disabled={updatingLanguages || !addableLanguages.length}>
              <IconPlus className="h-4 w-4 text-white" />
              {t<string>('form.builder.translations.addLanguage')}
              <IconChevronDown className="h-4 w-4 text-white" />
            </Button>
          </Dropdown>
        </header>
        <TranslationTable
          columns={columns}
          defaultLanguage={defaultLanguage}
          updatingLanguages={updatingLanguages}
          onLanguageAction={handleLanguageAction}
          onSave={handleSave}
          onCellFocus={(language, fieldId) => setPreview({ language, fieldId })}
        />
      </div>
      {sourceModal}
      <MobilePreview
        language={previewColumn.language}
        languages={columns.map(({ language, title }) => ({
          value: language,
          label: title
        }))}
        onLanguageChange={language => setPreview({ language, fieldId: preview?.fieldId })}
        fieldId={preview?.fieldId}
      />
    </div>
  )
}
