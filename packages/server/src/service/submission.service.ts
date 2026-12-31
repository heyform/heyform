import { Answer, FieldKindEnum, SubmissionEditSource } from '@heyform-inc/shared-types-enums'
import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common'
import { isDeepStrictEqual } from 'node:util'

import { answerToText } from './export-file.service'
import { FormService } from './form.service'
import { RedisService } from './redis.service'
import { date, nanoidCustomAlphabet, timestamp } from '@heyform-inc/utils'
import { clearFormAnalyticCache } from '@model'
import { ChoiceLimit, collectChoiceLimits, isAnswered } from '@utils'

import { DuplicateKeyError } from '../database/duplicate-key-error'
import {
  FindSubmissionOptions,
  NewSubmission,
  Submission,
  SubmissionRepository,
  UpdateCategoryOptions
} from '../repository/submission/submission.repository'

const PSEUDONYM_ID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const PSEUDONYM_ID_LENGTH = 8
const PSEUDONYM_ID_MAX_ATTEMPTS = 5
const SEARCH_BATCH_SIZE = 500
const PROTECTED_ANSWER_KINDS = [
  FieldKindEnum.FILE_UPLOAD,
  FieldKindEnum.SIGNATURE,
  FieldKindEnum.PAYMENT
]

export function generatePseudonymId(): string {
  const value = nanoidCustomAlphabet(PSEUDONYM_ID_ALPHABET, PSEUDONYM_ID_LENGTH)
  return `${value.slice(0, 4)}-${value.slice(4)}`
}

function isPseudonymIdCollision(error: unknown): boolean {
  return error instanceof DuplicateKeyError && error.fields.includes('pseudonymId')
}

@Injectable()
export class SubmissionService {
  constructor(
    private readonly repository: SubmissionRepository,
    private readonly formService: FormService,
    private readonly redisService: RedisService
  ) {}

  async findById(id: string) {
    return this.repository.findById(id)
  }

  async findByFormId(formId: string, submissionId: string) {
    return this.repository.findByFormId(formId, submissionId)
  }

  async findAll(options: FindSubmissionOptions) {
    const rows = await this.repository.findAll(options)
    return rows.map(row => ({ ...row, toJSON: () => row }))
  }

  private async *batches(options: FindSubmissionOptions, limit: number) {
    let beforeId = options.beforeId
    while (true) {
      const rows = await this.findAll({ ...options, beforeId, limit })
      if (!rows.length) return
      yield rows
      if (rows.length < limit) return
      beforeId = rows[rows.length - 1].id
    }
  }

  throttleSearch(apiKeyId: string) {
    return this.redisService.throttler(`submission-search:${apiKeyId}`, 30, '1m')
  }

  // A page of the submissions with an answer that contains the text, and how many match in all.
  // Answers are compared as the text people see: a choice is stored as an ID and only its label
  // is searchable, which no database query can do. So this reads the submissions in batches.
  async search(options: FindSubmissionOptions, text: string, fieldId?: string) {
    const { page = 1, limit = 30, ...filter } = options
    const needle = text.toLowerCase()
    const skip = (page - 1) * limit
    const submissions: Awaited<ReturnType<SubmissionService['findAll']>> = []
    let total = 0

    for await (const rows of this.batches(filter, SEARCH_BATCH_SIZE)) {
      for (const row of rows) {
        const matches = row.answers.some(
          answer =>
            (!fieldId || answer.id === fieldId) &&
            answerToText(answer).toLowerCase().includes(needle)
        )

        if (matches) {
          if (total >= skip && submissions.length < limit) submissions.push(row)
          total += 1
        }
      }
    }

    return { total, submissions }
  }

  async countAllWithFieldId(formId: string, fieldId: string, otherOnly?: boolean) {
    return this.repository.countAllWithFieldId(formId, fieldId, otherOnly)
  }

  async findAllWithFieldId(
    formId: string,
    fieldId: string,
    page?: number,
    limit?: number,
    otherOnly?: boolean
  ) {
    return this.repository.findAllWithFieldId(formId, fieldId, page, limit, otherOnly)
  }

  async findAllGroupInFieldIds(formId: string, fieldIds: string[], limit?: number) {
    return this.repository.findAllGroupInFieldIds(formId, fieldIds, limit)
  }

  async count(options: FindSubmissionOptions) {
    return this.repository.count(options)
  }

  async countAll(formIds: string[], createdSince?: Date) {
    return this.repository.countAll(formIds, createdSince)
  }

  async countInForms(formIds: string[]) {
    return this.repository.countInForms(formIds)
  }

  async create(submission: NewSubmission) {
    const id = await this.repository.create(submission)
    await clearFormAnalyticCache(this.redisService, submission.formId)
    return id
  }

  async countByChoices(formId: string, choiceLimits: ChoiceLimit[]) {
    return this.repository.countByChoices(formId, choiceLimits)
  }

  async maskAsPrivate(formId: string, submissionIds?: string[]) {
    return this.repository.maskAsPrivate(formId, submissionIds)
  }

  async deleteByIds(formId: string, submissionIds?: string[]) {
    return this.repository.deleteByIds(formId, submissionIds)
  }

  async deleteAll(formId: string | string[]) {
    return this.repository.deleteAll(formId)
  }

  async deletePrivateBefore(endAt: number) {
    return this.repository.deletePrivateBefore(endAt)
  }

  async updateCategory(options: UpdateCategoryOptions) {
    return this.repository.updateCategory(options)
  }

  async findByIds(formId: string, submissionIds: string[]) {
    return this.repository.findByIds(formId, submissionIds)
  }

  // For every change to an answer after it was submitted. It keeps the old answer and who changed
  // it, so nobody can alter the results without a trace.
  async editAnswer(
    submission: Pick<Submission, 'id' | 'formId' | 'answers'>,
    answer: Answer,
    editedBy: string,
    source: SubmissionEditSource
  ) {
    const { id, formId } = submission
    // The new answer carries the current form's choices and limits.
    const limits = collectChoiceLimits([answer], [answer])
    const limited = limits.length > 0

    return this.withQuotaLock(formId, limited, async () => {
      // A choice may have been released while this edit waited for the lock.
      const row = limited ? await this.findByFormId(formId, id) : submission
      if (!row) return false

      const current = row.answers.find(item => item.id === answer.id)
      if (
        PROTECTED_ANSWER_KINDS.includes(answer.kind) ||
        PROTECTED_ANSWER_KINDS.includes(current?.kind)
      ) {
        throw new BadRequestException('This answer cannot be edited')
      }
      if (
        (!isAnswered(current?.value) && !isAnswered(answer.value)) ||
        isDeepStrictEqual(current?.value, answer.value)
      ) {
        return true
      }

      const selected = current?.value?.value
      await this.checkChoiceLimits(
        formId,
        limits.filter(limit => !Array.isArray(selected) || !selected.includes(limit.choiceId))
      )
      return this.repository.editAnswer(id, answer, {
        editedBy,
        source,
        editedAt: timestamp()
      })
    })
  }

  async countEdited(formId: string) {
    return this.repository.countEdited(formId)
  }

  async updateAnswer(submissionId: string, answer: Answer) {
    return this.repository.updateAnswer(submissionId, answer)
  }

  async analytic(formId: string, startAt: number, endAt: number) {
    return this.repository.analytic(formId, startAt, endAt)
  }

  countInForm(formId: string) {
    return this.countAll([formId])
  }

  async countAllInTeam(teamId: string) {
    const forms = await this.formService.findAllInTeam(teamId)
    return this.countAll(
      forms.map(form => form.id),
      date().startOf('month').toDate()
    )
  }

  async countInTeams(teamIds: string[]) {
    const forms = await this.formService.findAllInTeam(teamIds)
    return this.countInForms(forms.map(form => form.id))
  }

  async findAllByForm(formId: string, withIp = false): Promise<Submission[]> {
    const submissions: Submission[] = []
    for await (const rows of this.batches({ formId, withIp }, 1000)) {
      submissions.push(...rows)
    }

    return submissions
  }

  private withQuotaLock<T>(formId: string, needed: boolean, write: () => Promise<T>) {
    if (!needed) return write()

    // Serialize the authoritative count and write so concurrent submissions and edits
    // cannot both take the last place.
    return this.redisService.withLock(`submission-quota:${formId}`, '30s', write)
  }

  private async checkChoiceLimits(formId: string, choiceLimits: ChoiceLimit[]) {
    if (!choiceLimits.length) return

    const counts = await this.countByChoices(formId, choiceLimits)
    const full = choiceLimits.find(
      row => (counts[`${row.fieldId}:${row.choiceId}`] ?? 0) >= row.limit
    )

    if (full) {
      throw new BadRequestException(`The option "${full.label}" is full, please choose another one`)
    }
  }

  public async createWithinQuota(
    submission: NewSubmission,
    quotaLimit?: number,
    choiceLimits: ChoiceLimit[] = []
  ): Promise<string> {
    const hasQuota = Number.isSafeInteger(quotaLimit) && quotaLimit! >= 1

    return this.withQuotaLock(submission.formId, hasQuota || choiceLimits.length > 0, async () => {
      if (hasQuota) {
        const count = await this.countInForm(submission.formId)

        if (count >= quotaLimit!) {
          throw new BadRequestException(
            'The submission quota exceeds, new submissions are no longer accepted'
          )
        }
      }

      await this.checkChoiceLimits(submission.formId, choiceLimits)
      return this.create(submission)
    })
  }

  public async createWithPseudonymWithinQuota(
    submission: NewSubmission,
    quotaLimit?: number,
    choiceLimits: ChoiceLimit[] = [],
    generateId: () => string = generatePseudonymId
  ): Promise<{ id: string; pseudonymId: string }> {
    for (let attempt = 0; attempt < PSEUDONYM_ID_MAX_ATTEMPTS; attempt += 1) {
      const pseudonymId = generateId()

      try {
        const id = await this.createWithinQuota(
          {
            ...submission,
            pseudonymId
          },
          quotaLimit,
          choiceLimits
        )

        return { id, pseudonymId }
      } catch (error) {
        if (!isPseudonymIdCollision(error)) {
          throw error
        }
      }
    }

    throw new InternalServerErrorException('Failed to generate a unique pseudonym ID')
  }
}
