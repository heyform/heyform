import {
  AnswerValue,
  CHOICES_FIELD_KINDS,
  FieldKindEnum,
  QUESTION_FIELD_KINDS,
  RATING_FIELD_KINDS
} from '@heyform-inc/shared-types-enums'
import { InjectQueue } from '@nestjs/bull'
import { Injectable } from '@nestjs/common'
import { Queue } from 'bull'

import { FormService } from './form.service'
import { RedisService } from './redis.service'
import { SubmissionService } from './submission.service'
import { FORM_REPORT_RATE } from '@environments'
import { OTHER_CHOICE_ID, flattenFields, htmlUtils } from '@heyform-inc/answer-utils'
import { helper, hs } from '@heyform-inc/utils'
import { FormModel, FormReportResponse } from '@model'
import { OTHER_REPORT_FIELD_KINDS } from '@utils'

import { FormReportRepository } from '../repository/form/form-report.repository'

// An optional question the respondent skipped is stored as '' (or no choices), not left out.
// It isn't an answer, so it mustn't count as a response or as a rating of 0.
function isAnswered(value: AnswerValue): boolean {
  if (helper.isPlainObject(value) && helper.isArray(value.value)) {
    return value.value.length > 0 || helper.isString(value.other)
  }

  return helper.isValid(value)
}

@Injectable()
export class FormReportService {
  constructor(
    private readonly repository: FormReportRepository,
    private readonly formService: FormService,
    private readonly redisService: RedisService,
    private readonly submissionService: SubmissionService,
    @InjectQueue('FormReportQueue')
    private readonly formReportQueue: Queue
  ) {}

  public async findById(formId: string) {
    return this.repository.findByForm(formId)
  }

  // The stored report in words: published questions with their titles and choice labels
  public async describe(form: Pick<FormModel, 'id' | 'fields'>) {
    const [report, total, edited] = await Promise.all([
      this.findById(form.id),
      this.submissionService.count({ formId: form.id }),
      this.submissionService.countEdited(form.id)
    ])
    const responses = report?.responses ?? []
    const questions = flattenFields(form.fields)
      .filter(field => QUESTION_FIELD_KINDS.includes(field.kind))
      .map(field => {
        const row = responses.find(response => response.id === field.id)
        const counts = row?.chooses ?? []
        const question = {
          id: field.id,
          kind: field.kind,
          title: helper.isArray(field.title)
            ? htmlUtils.plain(htmlUtils.serialize(field.title))
            : String(field.title ?? ''),
          answered: row?.count ?? 0
        }

        if (RATING_FIELD_KINDS.includes(field.kind)) {
          return {
            ...question,
            average: row?.average ?? 0,
            // Counts are stored at the index of their score, with gaps for unused scores
            scores: Array.from(counts as unknown as (number | null)[], (count, score) => ({
              score,
              count: count ?? 0
            })).filter(({ count }) => count > 0)
          }
        }

        if (field.kind === FieldKindEnum.YES_NO || CHOICES_FIELD_KINDS.includes(field.kind)) {
          const countOf = (id: string) => counts.find(choice => choice?.id === id)?.count ?? 0
          const other = countOf(OTHER_CHOICE_ID)

          return {
            ...question,
            choices: [
              ...(field.properties?.choices ?? []).map(({ id, label }) => ({
                id,
                label,
                count: countOf(id)
              })),
              ...(other > 0 || field.properties?.allowOther
                ? [{ id: OTHER_CHOICE_ID, label: 'Other', count: other }]
                : [])
            ]
          }
        }

        return question
      })

    return { total, edited, questions }
  }

  public async addQueue(formId: string): Promise<void> {
    const redisKey = `rate:FormReportQueue:${formId}`
    const count = await this.redisService.incrementWithExpiry(redisKey, FORM_REPORT_RATE)

    if (count === 1) {
      await this.formReportQueue.add({ formId })
    } else if (count === 2) {
      // One delayed rebuild covers every further change in this fixed Redis window.
      await this.formReportQueue.add({ formId }, { delay: hs(FORM_REPORT_RATE) * 1000 })
    }
  }

  public async generate(formId: string): Promise<void> {
    const form = await this.formService.findById(formId)
    if (!form) {
      return
    }

    const fields = flattenFields(form.fields)
    const submissions = fields.length ? await this.submissionService.findAllByForm(formId) : []
    const responses: FormReportResponse[] = []

    for (const field of fields) {
      const answers = submissions
        .map(submission => submission.answers.find(answer => answer.id === field.id))
        .filter(answer => answer && isAnswered(answer.value))
      const count = answers.length

      if (count < 1) {
        continue
      }

      const response = {
        id: field.id,
        total: submissions.length,
        count,
        average: 0,
        chooses: []
      }
      // "Other" answers, typed or left blank, are counted beside the options.
      let otherCount = 0

      for (const answer of answers) {
        switch (field.kind as any) {
          case FieldKindEnum.YES_NO:
          case FieldKindEnum.MULTIPLE_CHOICE:
          case FieldKindEnum.PICTURE_CHOICE:
          case 'custom_single':
          case 'custom_multiple':
            const choices = field.properties.choices

            if (helper.isValidArray(choices)) {
              let values = answer.value.value || []

              if (answer.kind === FieldKindEnum.YES_NO) {
                values = [answer.value]
              } else if (helper.isString(answer.value.other)) {
                otherCount += 1
              }

              response.chooses = choices!.map(choice => {
                const count = values.includes(choice.id) ? 1 : 0
                const prevChoice = response.chooses.find(row => row.id === choice.id)
                const prevCount = prevChoice?.count ?? 0

                return {
                  id: choice.id,
                  count: prevCount + count
                } as any
              })
            }
            break

          case FieldKindEnum.OPINION_SCALE:
          case FieldKindEnum.RATING:
            const value = Number(answer.value)

            response.average += value
            response.chooses[value] = (response.chooses[value] || 0) + 1
            break
        }
      }

      // Always written, even at zero, so a report without it is one built before "Other" was counted.
      if (OTHER_REPORT_FIELD_KINDS.includes(field.kind)) {
        response.chooses.push({ id: OTHER_CHOICE_ID, count: otherCount } as any)
      }

      response.average = parseFloat((response.average / response.count).toFixed(1))

      if (isNaN(response.average)) {
        response.average = 0
      }

      responses.push(response)
    }

    const formReport = await this.findById(formId)

    if (formReport) {
      await this.update(formReport.id, { responses })
    } else if (submissions.length) {
      await this.create({
        formId,
        responses
      })
    }
  }

  create(data: { formId: string; responses: FormReportResponse[] }) {
    return this.repository.create(data)
  }
  update(id: string, { responses }: { responses: FormReportResponse[] }) {
    return this.repository.update(id, responses)
  }
}
