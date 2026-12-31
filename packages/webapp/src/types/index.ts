import {
  FormField,
  FormModel,
  Logic,
  SubmissionEdit,
  SubmissionModel,
  ThemeSettings
} from '@heyform-inc/shared-types-enums'

export * from './agent'
export * from './ai'

export interface SubmissionEditType extends Omit<SubmissionEdit, 'editedBy'> {
  // Not set once the account is deleted
  editorName?: string
}

export interface SubmissionType extends Omit<SubmissionModel, 'edits'> {
  pseudonymId?: string
  edits?: SubmissionEditType[]
}

// Extend the published shared types until the next shared package release.
export interface FormThemeSettings extends ThemeSettings {
  favicon?: string | null
}

export interface FormType extends Omit<FormModel, 'fields'> {
  themeSettings?: FormThemeSettings
  drafts?: FormField[]
  draftLogics?: Logic[]
  version: number
  fieldsUpdatedAt: number
  isDraft: boolean
  canPublish: boolean
  customReport: {
    id: string
    hiddenFields: string[]
    theme: AnyMap
    enablePublicAccess: boolean
  }
}

export interface ChangelogType {
  id: number
  version: string
  changelog: string
  url: string
  publishedAt: string
}

export * from './form'
export * from './user'
export * from './workspace'
