import { useDebounceFn } from 'ahooks'
import { FC, RefObject, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { TranslationRow } from './utils'
import { htmlUtils } from '@heyform-inc/answer-utils'

import { Badge, Input, Tooltip } from '@/components'

import { sanitizeRichTextHTML } from '../Compose/Blocks/Block'
import { RichText } from '../RichText'

interface TranslationInputProps {
  row: TranslationRow
  label: string
  onSave: (row: TranslationRow, value: string) => void
}

// Rich text counts as empty when it has no visible text, so a stray <br> doesn't save
function normalize(row: TranslationRow, value: string): string {
  if (row.rich) {
    return htmlUtils.plain(value).trim() ? value : ''
  }

  return value.trim()
}

// One string: its original text, and its translation, saved shortly after typing stops
export const TranslationInput: FC<TranslationInputProps> = ({ row, label, onSave }) => {
  const { t } = useTranslation()
  const richRef = useRef<HTMLDivElement>(null)
  const [value, setValue] = useState(row.value)

  const { run: save, flush } = useDebounceFn(
    (next: string) => {
      const normalized = normalize(row, next)

      if (normalized !== row.value) {
        onSave(row, normalized)
      }
    },
    { wait: 600 }
  )

  useEffect(() => {
    if (row.rich && richRef.current) {
      richRef.current.innerHTML = sanitizeRichTextHTML(row.value)
    }
    // Only when the row is first shown: the editor keeps what is typed in it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div
      className="grid grid-cols-1 gap-x-6 gap-y-2 py-3 sm:grid-cols-2"
      data-slot="translation-row"
      data-status={row.status}
    >
      <div className="min-w-0">
        <div className="text-secondary flex items-center gap-x-2 text-xs font-medium">
          {label}
          {row.status === 'outdated' && (
            <Tooltip
              label={t('form.builder.translations.outdatedTip', {
                text: htmlUtils.plain(row.translatedFrom || '')
              })}
            >
              <span>
                <Badge color="amber">{t('form.builder.translations.outdated')}</Badge>
              </span>
            </Tooltip>
          )}
        </div>
        <div className="text-primary mt-1 break-words text-sm/6">
          {row.rich ? htmlUtils.plain(row.source) : row.source}
        </div>
      </div>

      <div className="min-w-0">
        {row.rich ? (
          <RichText
            className="border-input text-primary focus-within:border-primary min-h-9 rounded-lg border px-3 py-1.5 text-sm/6"
            innerRef={richRef as RefObject<HTMLDivElement>}
            placeholder={t('form.builder.translations.placeholder')}
            aria-label={label}
            onBlur={flush}
            onChange={save}
          />
        ) : (
          <Input
            value={value}
            placeholder={t('form.builder.translations.placeholder')}
            aria-label={label}
            onChange={(next: string) => {
              setValue(next)
              save(next)
            }}
            onBlur={flush}
          />
        )}
      </div>
    </div>
  )
}
