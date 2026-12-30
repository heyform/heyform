import { escapeHtmlText, htmlUtils } from '@heyform-inc/answer-utils'

import { FormFieldType } from '@/types'

import { sanitizeRichTextHTML } from '../Compose/Blocks/Block'
import { Draft, allFields, plainTitle } from './draft'

// Inserted answers, variables and hidden fields are elements in the builder. The model reads and
// writes them as {{question:ID}}, {{variable:ID}} and {{hidden:NAME}}.
const ELEMENTS: Record<string, string> = {
  question: 'mention',
  variable: 'variable',
  hidden: 'hiddenfield'
}
const ELEMENT_REGEX = /<span[^>]*\sdata-(mention|variable|hiddenfield)="([^"]*)"[^>]*>.*?<\/span>/g
// Tags are matched too, so that what is in their attributes stays as it is
const TOKEN_REGEX = /<[^>]*>|\{\{\s*(question|variable|hidden)\s*:\s*([^{}]+?)\s*\}\}/g

export function toModelText(value: FormFieldType['title']): string {
  const html = Array.isArray(value) ? htmlUtils.serialize(value) : value || ''
  return html
    .replace(ELEMENT_REGEX, (_, type, id) => {
      const name = Object.keys(ELEMENTS).find(key => ELEMENTS[key] === type)
      return `{{${name}:${id}}}`
    })
    .replace(/&nbsp;|\u00a0/g, ' ')
    .replace(/&amp;(?!#?\w+;)/g, '&')
}

function labelOf(
  { fields, variables, hiddenFields }: Omit<Draft, 'theme' | 'settings'>,
  type: string,
  id: string
): string | undefined {
  if (type === 'question') {
    const field = allFields(fields).find(field => field.id === id)
    return field && (plainTitle(field) || 'Untitled question')
  }
  return type === 'variable'
    ? variables.find(variable => variable.id === id)?.name
    : hiddenFields.find(({ name }) => name === id)?.name
}

// The builder shows this as HTML, so only what someone could type there themselves gets through.
export function fromModelText(text: string, draft: Draft): string {
  return sanitizeRichTextHTML(text.trim().replace(/\r?\n/g, '<br>')).replace(
    TOKEN_REGEX,
    (match, type, id) => {
      if (!type) return match
      const label = labelOf(draft, type, id)
      if (label === undefined) throw new Error(`There is no ${type} "${id}" to show in the text`)
      const name = ELEMENTS[type]
      return `<span class="${name}" contenteditable="false" data-${name}="${escapeAttribute(id)}">@${escapeHtmlText(label)}</span>`
    }
  )
}

function escapeAttribute(value: string) {
  return escapeHtmlText(value).replace(/"/g, '&quot;')
}

// An inserted answer is labelled with its question's title, which an edit may have changed.
export function refreshLabels(draft: Draft): FormFieldType[] {
  const refresh = (html: FormFieldType['title']) =>
    typeof html === 'string'
      ? html.replace(
          /(<span[^>]*\sdata-mention="([^"]*)"[^>]*>).*?(<\/span>)/g,
          (all, start, id) => {
            const label = labelOf(draft, 'question', id)
            return label === undefined ? all : `${start}@${escapeHtmlText(label)}</span>`
          }
        )
      : html
  const refreshField = (field: FormFieldType): FormFieldType => ({
    ...field,
    title: refresh(field.title),
    description: refresh(field.description),
    ...(field.properties?.fields && {
      properties: { ...field.properties, fields: field.properties.fields.map(refreshField) }
    })
  })
  return draft.fields.map(refreshField)
}
