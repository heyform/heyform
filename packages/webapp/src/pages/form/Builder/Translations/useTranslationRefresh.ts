import { useEffect, useRef, useState } from 'react'

import { getTranslationSections, setTranslationValue } from './utils'
import { FormService } from '@/services'

import { useFormStore } from '@/store'
import type { FormFieldType, FormType } from '@/types'

const REFRESH_INTERVAL = 3_000
const REFRESH_ATTEMPTS = 20

export function useTranslationRefresh(form: FormType, fields: FormFieldType[]) {
  const updateForm = useFormStore(state => state.updateForm)
  const [isStreaming, setIsStreaming] = useState(false)
  const stream = useRef<AbortController | undefined>(undefined)
  const [refresh, setRefresh] = useState<'once' | string[]>()
  const formId = form.id
  const hasMissing =
    !!refresh &&
    refresh !== 'once' &&
    (form.settings?.languages || []).some(
      language =>
        language !== (form.settings?.sourceLanguage || form.settings?.locale || 'en') &&
        refresh.includes(language) &&
        getTranslationSections(fields, form.settings, form.translations?.[language]).some(section =>
          section.rows.some(row => row.status === 'missing')
        )
    )

  useEffect(() => {
    if (!refresh) return
    if (refresh !== 'once' && !hasMissing) {
      setRefresh(undefined)
      return
    }

    let cancelled = false
    let attempts = 0
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      const before = useFormStore.getState().form
      try {
        const result = await FormService.detail(formId)
        const current = useFormStore.getState().form
        if (
          !cancelled &&
          current?.id === formId &&
          current?.translations === before?.translations
        ) {
          updateForm({ translations: result.translations })
        }
      } catch {
        // Retry on the next refresh.
      }
      if (cancelled) return
      if (++attempts >= REFRESH_ATTEMPTS || refresh === 'once') {
        setRefresh(undefined)
      } else {
        timer = setTimeout(poll, REFRESH_INTERVAL)
      }
    }

    timer = setTimeout(poll, refresh === 'once' ? 0 : REFRESH_INTERVAL)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [refresh, formId, hasMissing, updateForm])

  useEffect(() => {
    setIsStreaming(false)
    return () => {
      stream.current?.abort()
      stream.current = undefined
    }
  }, [formId])

  async function startAutoTranslate() {
    if (stream.current) return

    const controller = new AbortController()
    stream.current = controller
    setIsStreaming(true)
    const before = useFormStore.getState().form?.translations
    try {
      await FormService.streamTranslations(formId, controller.signal, item => {
        const current = useFormStore.getState().form
        if (controller.signal.aborted || current?.id !== formId) return

        const { language, fieldId: id, key, itemId, source, value } = item
        const translations = current.translations
        const previousField = before?.[language]?.[id]?.[key]
        const currentField = translations?.[language]?.[id]?.[key]
        // An edit saved locally since the stream started takes precedence over a delayed event.
        if (
          (itemId ? currentField?.[itemId] : currentField) !==
          (itemId ? previousField?.[itemId] : previousField)
        )
          return

        updateForm({
          translations: {
            ...translations,
            [language]: setTranslationValue(
              translations?.[language],
              { id, key, itemId, source },
              value
            )
          }
        })
      })
    } catch (error) {
      if (!controller.signal.aborted) throw error
    } finally {
      if (stream.current === controller) {
        stream.current = undefined
        setIsStreaming(false)
        // Recover concurrent edits or a saved cell whose final event was lost in transit.
        setRefresh(current => current ?? 'once')
      }
    }
  }

  function refreshAddedLanguage(language: string) {
    setRefresh(current => (Array.isArray(current) ? [...current, language] : [language]))
  }

  return {
    isTranslating: isStreaming || hasMissing,
    isAutoTranslating: isStreaming,
    startAutoTranslate,
    refreshAddedLanguage
  }
}
