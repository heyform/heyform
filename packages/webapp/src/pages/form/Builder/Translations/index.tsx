import {
  IconDots,
  IconFileSpreadsheet,
  IconLanguage,
  IconPlayerPlay,
  IconPlus,
  IconSparkles
} from '@tabler/icons-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  type TranslationRow,
  countUntranslated,
  getTranslationSections,
  setTranslationValue
} from './utils'
import { FormService } from '@/services'
import { FORM_TRANSLATION_ID, htmlUtils } from '@heyform-inc/answer-utils'

import { Button, Dropdown, EmptyState, Select, useToast } from '@/components'
import { FORM_LANGUAGE_OPTIONS } from '@/consts'
import { useAppStore, useFormStore } from '@/store'

import { useStoreContext } from '../store'
import { TranslationInput } from './TranslationInput'
import { TranslationCSVError, readTranslationCSV, toTranslationCSV } from './csv'

// The most strings the server takes in one save
const IMPORT_BATCH_SIZE = 500

// How often, and how many times, to look for Auto translate's results
const REFRESH_INTERVAL = 3_000
const REFRESH_ATTEMPTS = 20

export default function BuilderTranslations() {
  const { t } = useTranslation()
  const toast = useToast()
  const { state } = useStoreContext()
  const { openModal } = useAppStore()
  const { form, updateForm, updateSettings } = useFormStore()

  const primary = form?.settings?.locale || 'en'
  const languages = useMemo(
    () => (form?.settings?.languages || []).filter(l => l !== primary),
    [form?.settings?.languages, primary]
  )
  const [language, setLanguage] = useState<string | undefined>(languages[0])
  const [isTranslating, setIsTranslating] = useState(false)
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const fileRef = useRef<HTMLInputElement>(null)
  const [isImporting, setIsImporting] = useState(false)

  useEffect(() => {
    if (!language || !languages.includes(language)) {
      setLanguage(languages[0])
    }
  }, [language, languages])

  useEffect(() => () => clearTimeout(refreshTimer.current), [])

  const languageLabel = useCallback(
    (value: string) => {
      const option = FORM_LANGUAGE_OPTIONS.find(l => l.value === value)
      return option ? t(option.translated) : value
    },
    [t]
  )

  const entries = language ? (form?.translations as Any)?.[language] : undefined
  const sections = useMemo(
    () => getTranslationSections(state.fields, form?.settings, entries),
    [state.fields, form?.settings, entries]
  )

  const addableLanguages = useMemo(
    () =>
      FORM_LANGUAGE_OPTIONS.filter(l => l.value !== primary && !languages.includes(l.value)).map(
        l => ({
          value: l.value,
          label: t(l.translated)
        })
      ),
    [languages, primary, t]
  )

  function showError(err: Any) {
    toast({
      title: t('components.error.title'),
      message: err?.message
    })
  }

  // The translations as the server has them now, for Auto translate's results
  async function refreshTranslations() {
    const result = await FormService.detail(form!.id)
    updateForm({ translations: result.translations })
  }

  function watchTranslations(attempt = 0) {
    clearTimeout(refreshTimer.current)

    if (attempt >= REFRESH_ATTEMPTS) {
      return setIsTranslating(false)
    }

    refreshTimer.current = setTimeout(async () => {
      try {
        await refreshTranslations()
      } catch {
        // Try again next time
      }
      watchTranslations(attempt + 1)
    }, REFRESH_INTERVAL)
  }

  async function updateLanguages(next: string[]) {
    await FormService.update(form!.id, { languages: next })
    updateSettings({ languages: next })
  }

  async function handleAddLanguage(value: string) {
    try {
      await updateLanguages([...languages, value])
      setLanguage(value)
      // The server translates a new language right away when Auto translate is available
      watchTranslations()
    } catch (err) {
      showError(err)
    }
  }

  async function handleRemoveLanguage() {
    try {
      await updateLanguages(languages.filter(l => l !== language))
    } catch (err) {
      showError(err)
    }
  }

  async function handleAutoTranslate() {
    setIsTranslating(true)

    try {
      await FormService.translate(form!.id, language!)
      toast({
        title: t('form.builder.translations.autoTranslateStarted')
      })
      watchTranslations()
    } catch (err) {
      setIsTranslating(false)
      showError(err)
    }
  }

  function handlePreview() {
    openModal('PreviewModal', { locale: language })
  }

  async function handleSave(row: TranslationRow, value: string): Promise<boolean> {
    const saving = language!

    try {
      await FormService.updateTranslations(form!.id, saving, [
        { fieldId: row.id, key: row.key, itemId: row.itemId, value }
      ])

      // Read the latest translations, since other rows may have saved meanwhile
      const latest = useFormStore.getState().form?.translations as Any

      updateForm({
        translations: {
          ...latest,
          [saving]: setTranslationValue(latest?.[saving], row, value)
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
      const csv = toTranslationCSV(sections, sectionHeading)
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')

      link.href = url
      link.download = `${form?.name || 'form'} (${language}).csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1_000)
    } else {
      fileRef.current?.click()
    }
  }

  // Saves every translation a file changes, then shows what the server has
  async function handleImportFile(file?: File) {
    if (!file || !language) {
      return
    }

    setIsImporting(true)

    try {
      const { changes, unknown } = readTranslationCSV(await file.text(), sections)

      for (let i = 0; i < changes.length; i += IMPORT_BATCH_SIZE) {
        await FormService.updateTranslations(
          form!.id,
          language,
          changes.slice(i, i + IMPORT_BATCH_SIZE).map(({ row, value }) => ({
            fieldId: row.id,
            key: row.key,
            itemId: row.itemId,
            value
          }))
        )
      }

      if (changes.length > 0) {
        await refreshTranslations()
      }

      toast({
        title:
          changes.length > 0
            ? t('form.builder.translations.importDone', { count: changes.length })
            : t('form.builder.translations.importNothing'),
        message:
          unknown > 0 ? t('form.builder.translations.importSkipped', { count: unknown }) : undefined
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

  function rowLabel(row: TranslationRow) {
    return t(`form.builder.translations.keys.${row.key}`)
  }

  function sectionHeading(section: (typeof sections)[number]) {
    if (section.id === FORM_TRANSLATION_ID) {
      return t('form.builder.translations.closedMessage')
    }

    const title = section.field?.title
    const plain = htmlUtils.plain(Array.isArray(title) ? htmlUtils.serialize(title) : title || '')

    return plain.trim() || t('form.builder.translations.untitled')
  }

  const addLanguage = (
    <Dropdown
      options={addableLanguages}
      contentProps={{ align: 'end' }}
      onClick={handleAddLanguage}
    >
      <Button.Ghost size="sm" disabled={addableLanguages.length < 1}>
        <IconPlus className="h-4 w-4" />
        {t('form.builder.translations.addLanguage')}
      </Button.Ghost>
    </Dropdown>
  )

  return (
    <div className="bg-foreground lg:ring-primary/5 flex min-w-0 flex-1 flex-col lg:rounded-lg lg:shadow-sm lg:ring-1">
      <div className="border-accent-light flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <h2 className="text-primary mr-auto text-sm/6 font-medium">
          {t('form.builder.translations.title')}
        </h2>

        {language && (
          <>
            <Select
              className="min-w-40"
              value={language}
              options={languages.map(l => ({ value: l, label: languageLabel(l) }))}
              contentProps={{ align: 'end' }}
              onChange={setLanguage}
            />
            <Dropdown
              options={[
                {
                  value: 'remove',
                  label: t('form.builder.translations.removeLanguage', {
                    language: languageLabel(language)
                  })
                }
              ]}
              contentProps={{ align: 'end' }}
              onClick={handleRemoveLanguage}
            >
              <Button.Link
                size="sm"
                iconOnly
                aria-label={String(
                  t('form.builder.translations.removeLanguage', {
                    language: languageLabel(language)
                  })
                )}
              >
                <IconDots className="h-5 w-5" />
              </Button.Link>
            </Dropdown>
            <Button.Ghost size="sm" loading={isTranslating} onClick={handleAutoTranslate}>
              <IconSparkles className="h-4 w-4" />
              {t('form.builder.translations.autoTranslate')}
            </Button.Ghost>
            <Button.Ghost size="sm" onClick={handlePreview}>
              <IconPlayerPlay className="h-4 w-4" />
              {t('form.builder.translations.preview')}
            </Button.Ghost>
            <Dropdown
              options={[
                { value: 'export', label: t('form.builder.translations.export') },
                { value: 'import', label: t('form.builder.translations.import') }
              ]}
              contentProps={{ align: 'end' }}
              onClick={handleImportExport}
            >
              <Button.Ghost size="sm" loading={isImporting} disabled={sections.length < 1}>
                <IconFileSpreadsheet className="h-4 w-4" />
                {t('form.builder.translations.importExport')}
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
          </>
        )}

        {addLanguage}
      </div>

      <div className="scrollbar flex-1 overflow-y-auto px-4 pb-8">
        {!language ? (
          <EmptyState
            className="mx-auto mt-24 max-w-md"
            icon={<IconLanguage className="h-8 w-8" />}
            headline={t('form.builder.translations.emptyHeadline')}
            subHeadline={t('form.builder.translations.emptySubHeadline')}
          />
        ) : sections.length < 1 ? (
          <p className="text-secondary mt-24 text-center text-sm">
            {t('form.builder.translations.noTexts')}
          </p>
        ) : (
          <div className="mx-auto max-w-4xl">
            <div className="text-secondary bg-foreground border-accent-light sticky top-0 z-10 hidden grid-cols-2 gap-x-6 border-b py-3 text-xs font-medium uppercase sm:grid">
              <div>
                {t('form.builder.translations.original')} · {languageLabel(primary)}
              </div>
              <div>
                {languageLabel(language)} ·{' '}
                {t('form.builder.translations.untranslated', {
                  count: countUntranslated(sections)
                })}
              </div>
            </div>

            {sections.map(section => (
              <section
                key={section.id}
                className="border-accent-light border-t pt-3"
                data-slot="translation-section"
              >
                <h3 className="text-primary truncate text-sm font-semibold">
                  {sectionHeading(section)}
                </h3>
                {section.rows.map(row => (
                  <TranslationInput
                    key={`${language}:${row.key}:${row.itemId || ''}`}
                    row={row}
                    label={rowLabel(row)}
                    onSave={handleSave}
                  />
                ))}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
