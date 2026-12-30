import type { FormField, FormStatusEnum } from '@heyform-inc/shared-types-enums'

import type { FormModel } from '@model'
import type { ConditionalTranslationWrite, TranslationChange } from '@utils'

export type FormData = Pick<
  FormModel,
  | 'teamId'
  | 'projectId'
  | 'memberId'
  | 'name'
  | 'description'
  | 'interactiveMode'
  | 'kind'
  | 'settings'
  | 'fields'
  | 'hiddenFields'
  | 'translations'
  | 'logics'
  | 'draftLogics'
  | 'variables'
  | 'fieldsUpdatedAt'
  | 'themeSettings'
  | 'stripeAccount'
  | 'retentionAt'
  | 'suspended'
  | '_drafts'
  | 'publishedAt'
  | 'version'
  | 'topic'
  | 'reference'
  | 'generatedAt'
  | 'status'
>
export type NewForm = Partial<FormData> &
  Pick<FormData, 'teamId' | 'projectId' | 'memberId'> & { id?: string }
export interface Form extends FormData {
  id: string
  drafts: FormField[]
  canPublish: boolean
  isDraft: boolean
  createdAt: Date
  updatedAt: Date
}

export interface FormFilter {
  ids?: string[]
  teamIds?: string[]
  projectIds?: string[]
  status?: FormStatusEnum
  keyword?: string
  expiredAt?: number
  recentFirst?: boolean
  limit?: number
}

export interface FormPatch {
  // Draft saves and publishes require a non-trashed form at this version.
  expectedVersion?: number
  values?: Partial<FormData>
  settings?: Partial<FormData['settings']>
  removeLanguages?: string[]
  themeSettings?: Partial<FormData['themeSettings']>
  revokeStripe?: boolean
  translations?: Array<TranslationChange & { language: string }>
}

export abstract class FormRepository {
  abstract findById(id: string, teamId?: string): Promise<Form | null>
  abstract list(filter: FormFilter): Promise<Form[]>
  abstract count(teamId?: string): Promise<number>
  abstract counts(
    group: 'teamId' | 'projectId',
    ids: string[]
  ): Promise<Array<{ _id: string; count: number }>>
  abstract create(data: NewForm): Promise<string>
  abstract update(ids: string[], patch: FormPatch): Promise<boolean>
  abstract writeTranslations(
    id: string,
    language: string,
    changes: ConditionalTranslationWrite
  ): Promise<{ acknowledged: boolean; matchedCount: number }>
  abstract migrateLegacyPassword(
    id: string,
    oldPassword: string,
    password: string
  ): Promise<boolean>
  abstract deleteTrashed(ids: string[]): Promise<boolean>
  abstract createField(id: string, field: FormField): Promise<boolean>
  abstract updateField(
    id: string,
    fieldId: string,
    updates: Record<string, unknown>
  ): Promise<boolean>
  abstract deleteField(id: string, fieldId: string): Promise<boolean>
}
