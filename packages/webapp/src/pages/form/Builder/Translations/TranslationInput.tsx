import { useDebounceFn } from 'ahooks'
import { FC, KeyboardEvent, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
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

// The text in one form, so the editor's HTML and the saved value compare equal when they say
// the same thing (the browser writes <br /> back as <br>). Rich text with no visible text counts
// as empty, so a stray <br> doesn't save.
function normalize(row: TranslationRow, value: string): string {
  if (row.rich) {
    return htmlUtils.plain(value).trim() ? htmlUtils.serialize(htmlUtils.parse(value)) : ''
  }

  return value.trim()
}

// A choice's label is one line
function preventNewLine(event: KeyboardEvent<HTMLElement>) {
  if (event.key === 'Enter') {
    event.preventDefault()
  }
}

// Save an edited translation shortly after typing stops.
export const TranslationInput: FC<TranslationInputProps> = ({ row, label, onSave }) => {
  const { t } = useTranslation()
  const richRef = useRef<HTMLDivElement>(null)
  const [value, setValue] = useState(row.value)
  const [isFocused, setIsFocused] = useState(false)

  // What the editor holds now, what the server last saved, and whether a save is running.
  // Saves run one at a time, each sending the latest text, until the two agree.
  const latest = useRef(normalize(row, row.value))
  const saved = useRef(latest.current)
  const isSaving = useRef(false)
  // Only text someone typed is saved: reading the editor back alone never counts as a change,
  // so an untouched outdated translation stays outdated
  const isEdited = useRef(false)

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
    isEdited.current = true
    latest.current = normalize(row, next)
    save()
  }

  function markEdited() {
    isEdited.current = true
  }

  // The editor's text right now, once it has been edited
  function readEditor() {
    if (isEdited.current && row.rich && richRef.current) {
      latest.current = normalize(row, richRef.current.innerHTML)
    }
  }

  function handleBlur() {
    setIsFocused(false)
    readEditor()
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
    const incoming = normalize(row, row.value)
    const hasOwnText = isFocused || latest.current !== saved.current || isSaving.current

    if (hasOwnText || incoming === saved.current) {
      return
    }

    latest.current = incoming
    saved.current = incoming
    setValue(row.value)

    if (row.rich && richRef.current) {
      richRef.current.innerHTML = sanitizeRichTextHTML(row.value)
    }
  }, [row.value, row.rich, isFocused])

  // Leaving the view saves what was typed last, before the editor goes away
  useLayoutEffect(
    () => () => {
      readEditor()

      if (latest.current !== saved.current) {
        persist()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  return (
    <div data-status={row.status}>
      {row.status === 'outdated' && (
        <Tooltip
          label={
            // Only the links changed when a choice reads the same as what it was translated from
            row.key === 'choices' &&
            htmlUtils.plain(row.translatedFrom || '') === htmlUtils.plain(row.source)
              ? t('form.builder.translations.outdatedLinksTip')
              : t('form.builder.translations.outdatedTip', {
                  text: htmlUtils.plain(row.translatedFrom || '')
                })
          }
        >
          <span>
            <Badge color="amber">{t('form.builder.translations.outdated')}</Badge>
          </span>
        </Tooltip>
      )}
      {row.rich ? (
        // Typing, pasting and formatting mark the row edited at once: the editor waits a
        // moment before onChange, and the row may be gone by then
        <div onInputCapture={markEdited} onPasteCapture={markEdited}>
          <RichText
            className="text-primary empty:before:text-secondary min-h-6 break-words text-sm/6 outline-none empty:before:pointer-events-none empty:before:content-[attr(placeholder)]"
            role="textbox"
            aria-multiline={!row.linkOnly}
            dir="auto"
            innerRef={richRef as RefObject<HTMLDivElement>}
            linkOnly={row.linkOnly}
            placeholder={t('form.builder.translations.placeholder')}
            aria-label={label}
            onFocus={() => setIsFocused(true)}
            // Blur and leaving the view read the editor directly, so its own short wait
            // before onChange never loses the last words typed
            onBlur={handleBlur}
            onKeyDown={row.linkOnly ? preventNewLine : undefined}
            onChange={handleChange}
          />
        </div>
      ) : (
        <Input.TextArea
          rows={1}
          dir="auto"
          className="[&_textarea]:resize-none [&_textarea]:rounded-none [&_textarea]:border-0 [&_textarea]:p-0 [&_textarea]:text-sm/6 [&_textarea]:[field-sizing:content]"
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
  )
}
