import type { ContactModel } from './audience'
import type { FieldKindEnum } from './enums/form'
import type { SubmissionCategoryEnum, SubmissionStatusEnum } from './enums/submission'
import type { HiddenField, Property, Variable } from './form'

export interface SharedColumns {
  id: string
  kind: FieldKindEnum
  properties?: Property
  value: any
}

export interface Answer extends SharedColumns {
  title: string
  description?: string
}

export interface HiddenFieldAnswer extends HiddenField {
  value: string
}

export type SubmissionEditSource = 'dashboard' | 'api' | 'agent'

// One change made to an answer after it was submitted
export interface SubmissionEdit {
  // Null if the question had no answer
  from: Answer | null
  to: Answer
  // User ID
  editedBy: string
  // Unix seconds
  editedAt: number
  source: SubmissionEditSource
}

export interface SubmissionModel {
  id: string
  formId: string
  pseudonymId?: string
  category: SubmissionCategoryEnum
  title: string
  contact?: ContactModel
  answers: Answer[]
  // Oldest first
  edits?: SubmissionEdit[]
  hiddenFields: HiddenFieldAnswer[]
  columns?: SharedColumns[]
  variables?: Variable[]
  startAt?: number
  endAt?: number
  ip?: string
  language?: string
  status: SubmissionStatusEnum
}
