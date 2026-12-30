import type {
  Answer,
  SubmissionCategoryEnum,
  SubmissionEdit,
  SubmissionModel
} from '@heyform-inc/shared-types-enums'

import type { ChoiceLimit, UserAgent } from '@utils'

export interface Submission extends SubmissionModel {
  _id: string
  edits: SubmissionEdit[]
  userAgent?: UserAgent
  createdAt: Date
  updatedAt: Date
}
export type NewSubmission = Pick<Submission, 'formId' | 'title'> &
  Partial<
    Omit<
      Submission,
      | 'id'
      | '_id'
      | 'formId'
      | 'title'
      | 'edits'
      | 'createdAt'
      | 'updatedAt'
      | 'contact'
      | 'columns'
    >
  >
export type SubmissionAnswerPage = Pick<Submission, 'id' | 'answers' | 'endAt'>
export interface AnswerGroup {
  _id: string
  answers: { submissionId: string; kind: Answer['kind']; value: Answer['value']; endAt?: number }[]
}
export interface FindSubmissionOptions {
  formId: string
  category?: SubmissionCategoryEnum
  labelId?: string
  // Submitted (endAt) from the first Unix second, up to but not including the second
  submittedFrom?: number
  submittedBefore?: number
  // Exclusive cursor in descending ID order
  beforeId?: string
  page?: number
  limit?: number
  // Load the respondent's IP address too
  withIp?: boolean
}

export interface UpdateCategoryOptions {
  formId: string
  submissionIds: string[]
  category: SubmissionCategoryEnum
}

export type AnswerEditor = Pick<SubmissionEdit, 'editedBy' | 'editedAt' | 'source'>

export abstract class SubmissionRepository {
  abstract findById(id: string): Promise<Submission | null>
  abstract findByFormId(formId: string, submissionId: string): Promise<Submission | null>
  abstract findAll(options: FindSubmissionOptions): Promise<Submission[]>
  abstract countAllWithFieldId(
    formId: string,
    fieldId: string,
    otherOnly?: boolean
  ): Promise<number>
  abstract findAllWithFieldId(
    formId: string,
    fieldId: string,
    page?: number,
    limit?: number,
    otherOnly?: boolean
  ): Promise<SubmissionAnswerPage[]>
  abstract findAllGroupInFieldIds(
    formId: string,
    fieldIds: string[],
    limit?: number
  ): Promise<AnswerGroup[]>
  abstract count(options: FindSubmissionOptions): Promise<number>
  abstract countAll(formIds: string[], createdSince?: Date): Promise<number>
  abstract countInForms(formIds: string[]): Promise<{ _id: string; count: number }[]>
  abstract create(submission: NewSubmission): Promise<string>
  abstract countByChoices(
    formId: string,
    choiceLimits: ChoiceLimit[]
  ): Promise<Record<string, number>>
  abstract maskAsPrivate(formId: string, submissionIds?: string[]): Promise<boolean>
  abstract deleteByIds(formId: string, submissionIds?: string[]): Promise<boolean>
  abstract deleteAll(formId: string | string[]): Promise<boolean>
  abstract deletePrivateBefore(endAt: number): Promise<void>
  abstract updateCategory(options: UpdateCategoryOptions): Promise<boolean>
  abstract findByIds(formId: string, submissionIds: string[]): Promise<Submission[]>
  // Changes an answer, or adds it if the question had none, and records the edit in the same write
  abstract editAnswer(submissionId: string, answer: Answer, editor: AnswerEditor): Promise<boolean>
  // Submissions with an edited answer
  abstract countEdited(formId: string): Promise<number>
  // For the respondent's own payment. A change made by anyone else goes through editAnswer.
  abstract updateAnswer(submissionId: string, answer: Answer): Promise<boolean>
  abstract analytic(
    formId: string,
    startAt: number,
    endAt: number
  ): Promise<{ _id: null; avgAverageTime: number; avgSubmissionCount: number }[]>
}
