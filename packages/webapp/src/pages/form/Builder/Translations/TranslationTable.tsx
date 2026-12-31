import { IconDots } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'

import { type TranslationRow, countUntranslated } from './utils'
import { getChoiceLabelHTML, htmlUtils } from '@heyform-inc/answer-utils'

import { Button, Dropdown } from '@/components'

import { TranslationInput } from './TranslationInput'
import type { TranslationCSVColumn } from './csv'

interface TranslationTableProps {
  columns: Array<TranslationCSVColumn & { title: string }>
  updatingLanguages: boolean
  onLanguageAction: (action: string, language: string) => void
  onCellFocus: (language: string, fieldId: string, key: string) => void
  onSave: (language: string, row: TranslationRow, value: string) => Promise<boolean>
}

export function TranslationTable({
  columns,
  updatingLanguages,
  onLanguageAction,
  onCellFocus,
  onSave
}: TranslationTableProps) {
  const { t } = useTranslation()
  const [source, ...targets] = columns

  return (
    <div className="scrollbar min-h-0 flex-1 overflow-auto pb-4">
      <table
        aria-label={t('form.builder.translations.title')}
        className="w-full table-fixed border-separate border-spacing-0 text-start text-sm"
        style={{ minWidth: `${columns.length * 18}rem` }}
      >
        <thead>
          <tr>
            {columns.map(({ language, title, sections }) => (
              <th
                key={language}
                scope="col"
                className="bg-background border-accent sticky top-0 z-10 border-b border-e px-4 py-0 last:border-e-0"
              >
                <div className="flex min-h-10 items-center gap-2">
                  <span
                    className="text-xs font-medium"
                    title={
                      language === source.language
                        ? undefined
                        : t('form.builder.translations.untranslated', {
                            count: countUntranslated(sections)
                          })
                    }
                  >
                    {title}
                  </span>
                  <Dropdown
                    options={[
                      language === source.language
                        ? { value: 'assign', label: t('form.builder.translations.assignLanguage') }
                        : {
                            value: 'remove',
                            label: t('form.builder.translations.removeLanguage', {
                              language: title
                            })
                          }
                    ]}
                    onClick={action => onLanguageAction(action, language)}
                    disabled={updatingLanguages}
                  >
                    <Button.Link
                      size="sm"
                      className="ms-auto shrink-0"
                      iconOnly
                      aria-label={t('form.builder.translations.languageMenu', {
                        language: title
                      })}
                    >
                      <IconDots className="h-4 w-4" />
                    </Button.Link>
                  </Dropdown>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {source.sections.map((section, sectionIndex) =>
            section.rows.map((row, rowIndex) => {
              const original = row.rich ? htmlUtils.plain(row.source) : row.source
              // A choice's links stay visible, so the translator can see where each one points
              const originalHTML = row.linkOnly ? getChoiceLabelHTML(row.source, true) : undefined
              return (
                <tr
                  key={JSON.stringify([row.id, row.key, row.itemId])}
                  className="[&:hover>*]:bg-primary/[2.5%] [&>:focus-within]:bg-primary/[2.5%]"
                >
                  <th
                    scope="row"
                    tabIndex={0}
                    onFocus={() => onCellFocus(source.language, row.id, row.key)}
                    className="border-accent focus:ring-primary cursor-pointer select-text whitespace-pre-wrap break-words border-b border-e px-4 py-2 text-start align-top font-normal leading-6 last:border-e-0 focus:outline-none focus:ring-1 focus:ring-inset"
                  >
                    {originalHTML ? (
                      <div
                        dir="auto"
                        className="[&_a]:underline"
                        dangerouslySetInnerHTML={{ __html: originalHTML }}
                      />
                    ) : (
                      <div dir="auto">{original}</div>
                    )}
                  </th>
                  {targets.map(({ language, title, sections }) => (
                    <td
                      key={language}
                      onFocus={() => onCellFocus(language, row.id, row.key)}
                      onClick={event => {
                        const cell = event.currentTarget
                        if (event.target === cell) {
                          cell
                            .querySelector<HTMLElement>('textarea, [contenteditable="true"]')
                            ?.focus()
                        }
                      }}
                      className="border-accent focus-within:ring-primary cursor-text border-b border-e px-4 py-2 align-top last:border-e-0 focus-within:ring-1 focus-within:ring-inset"
                    >
                      <TranslationInput
                        row={sections[sectionIndex].rows[rowIndex]}
                        label={`${title} · ${t(`form.builder.translations.keys.${row.key}`)} · ${original}`}
                        onSave={(editedRow, value) => onSave(language, editedRow, value)}
                      />
                    </td>
                  ))}
                </tr>
              )
            })
          )}
        </tbody>
      </table>
      {!source.sections.length && (
        <p className="text-secondary py-12 text-center text-sm">
          {t('form.builder.translations.noTexts')}
        </p>
      )}
    </div>
  )
}
