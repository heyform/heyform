import { useDebounceFn } from 'ahooks'
import { FC, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { TranslationRow } from './utils'
import { htmlUtils } from '@heyform-inc/answer-utils'

import { Badge, Input, Tooltip } from '@/components'

import { sanitizeRichTextHTML } from '../Compose/Blocks/Block'
import { RichText } from '../RichText'

interface TranslationInputProps {
  row: TranslationRow
  label: string
  // Resolves to whether the server saved it
  onSave: (row: TranslationRow, value: string) => Promise<boolean>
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
  const [isFocused, setIsFocused] = useState(false)

  // What the editor holds now, what the server last saved, and whether a save is running.
  // Saves run one at a time, each sending the latest text, until the two agree.
  const latest = useRef(row.value)
  const saved = useRef(row.value)
  const isSaving = useRef(false)

  async function persist() {
    if (isSaving.current) {
      // The running save sends the latest text when it finishes
      return
    }

    isSaving.current = true

    try {
      while (latest.current !== saved.current) {
        const next = latest.current

        if (!(await onSave(row, next))) {
          break
        }

        saved.current = next
      }
    } finally {
      isSaving.current = false
    }
  }

  const { run: save, flush } = useDebounceFn(persist, { wait: 600 })

  function handleChange(next: string) {
    latest.current = normalize(row, next)
    save()
  }

  function handleBlur() {
    setIsFocused(false)

    if (row.rich && richRef.current) {
      latest.current = normalize(row, richRef.current.innerHTML)
    }

    flush()
    persist()
  }

  useEffect(() => {
    if (row.rich && richRef.current) {
      richRef.current.innerHTML = sanitizeRichTextHTML(row.value)
    }
    // Only when the row is first shown; later values arrive through the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A translation that arrives from elsewhere, such as Auto translate, shows here unless this
  // row has text of its own that isn't saved yet
  useEffect(() => {
    const hasOwnText = isFocused || latest.current !== saved.current || isSaving.current

    if (hasOwnText || row.value === saved.current) {
      return
    }

    latest.current = row.value
    saved.current = row.value
    setValue(row.value)

    if (row.rich && richRef.current) {
      richRef.current.innerHTML = sanitizeRichTextHTML(row.value)
    }
  }, [row.value, row.rich, isFocused])

  // Leaving the view saves what was typed last, before the editor goes away
  useLayoutEffect(
    () => () => {
      if (row.rich && richRef.current) {
        latest.current = normalize(row, richRef.current.innerHTML)
      }

      if (latest.current !== saved.current) {
        persist()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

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
            onFocus={() => setIsFocused(true)}
            // Blur and leaving the view read the editor directly, so its own short wait
            // before onChange never loses the last words typed
            onBlur={handleBlur}
            onChange={handleChange}
          />
        ) : (
          <Input
            value={value}
            placeholder={t('form.builder.translations.placeholder')}
            aria-label={label}
            onFocus={() => setIsFocused(true)}
            onChange={(next: string) => {
              setValue(next)
              handleChange(next)
            }}
            onBlur={handleBlur}
          />
        )}
      </div>
    </div>
  )
}
