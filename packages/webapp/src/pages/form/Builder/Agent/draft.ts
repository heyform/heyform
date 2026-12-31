import {
  FieldKindEnum,
  FormSettings,
  FormTheme,
  HiddenField,
  Logic,
  Variable
} from '@heyform-inc/shared-types-enums'

import { flattenFields, htmlUtils } from '@heyform-inc/answer-utils'

import { FormFieldType } from '@/types'

// What the agent can edit. Every edit makes a new draft and leaves the old one as it was, which
// is what undoing an edit compares with.
export interface Draft {
  fields: FormFieldType[]
  logics: Logic[]
  variables: Variable[]
  hiddenFields: HiddenField[]
  theme: FormTheme
  settings: DisplaySettings
}

// The settings in the builder's own Settings view
export const DISPLAY_SETTINGS = [
  'enableProgress',
  'enableQuestionList',
  'enableNavigationArrows',
  'enableAutoAdvance',
  'enableLanguageSwitcher',
  'enableSubmitButtonText',
  'submitButtonText'
] as const

export type DisplaySettings = Pick<
  FormSettings,
  (typeof DISPLAY_SETTINGS)[number] | 'metaOGImageUrl'
>

// Settings nobody has touched are missing. Undoing the first change has to save what that means.
export function displaySettings(settings: FormSettings = {}): DisplaySettings {
  return {
    ...Object.fromEntries(
      DISPLAY_SETTINGS.map(key => [
        key,
        settings[key] ?? (key === 'submitButtonText' ? '' : key === 'enableNavigationArrows')
      ])
    ),
    metaOGImageUrl: settings.metaOGImageUrl ?? ''
  }
}

// Groups included, in the order people see them
export function allFields(fields: FormFieldType[]): FormFieldType[] {
  return flattenFields(fields, true) as FormFieldType[]
}

export function plainTitle(field?: Pick<FormFieldType, 'title'>): string {
  const title = Array.isArray(field?.title) ? htmlUtils.serialize(field.title) : field?.title
  return htmlUtils
    .plain(title || '')
    .replace(/\s+/g, ' ')
    .trim()
}

// For messages to the model
export function nameOf(field?: FormFieldType): string {
  return `"${plainTitle(field) || field?.kind}" (${field?.id})`
}

export const isEnding = ({ kind }: FormFieldType) => kind === FieldKindEnum.THANK_YOU
export const isWelcome = ({ kind }: FormFieldType) => kind === FieldKindEnum.WELCOME
export const isGroup = ({ kind }: FormFieldType) => kind === FieldKindEnum.GROUP
