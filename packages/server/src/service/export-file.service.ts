import {
  Answer,
  FieldKindEnum,
  FormField,
  HiddenField,
  STATEMENT_FIELD_KINDS
} from '@heyform-inc/shared-types-enums'
import { Injectable } from '@nestjs/common'
import { FieldInfo, parseAsync } from 'json2csv'

import { choiceMatrixAnswers, htmlUtils, parsePlainAnswer } from '@heyform-inc/answer-utils'
import { helper, unixDate } from '@heyform-inc/utils'

import type { Submission as SubmissionModel } from '../repository/submission/submission.repository'

const FIELD_ID_KEY = '#'
const PSEUDONYM_ID_KEY = 'Pseudonym ID'
const START_DATE_KEY = 'Start Date (UTC)'
const SUBMIT_DATE_KEY = 'Submit Date (UTC)'
const IP_ADDRESS_KEY = 'IP Address'
const LANGUAGE_KEY = 'Language'
const EDITED_ANSWERS_KEY = 'Edited Answers'
const SPREADSHEET_FORMULA_PREFIXES = new Set(['=', '+', '-', '@'])
const NEGATIVE_NUMBER_REGEX = /^-\d+(\.\d+)?(e[+-]?\d+)?$/

function neutralizeSpreadsheetFormula(value: string): string {
  // A plain negative number can't run anything, and a quote would turn it into text
  if (NEGATIVE_NUMBER_REGEX.test(value)) {
    return value
  }

  let index = 0

  while (index < value.length) {
    const character = value[index]
    const code = character.charCodeAt(0)
    const isControlCharacter = code <= 0x1f || (code >= 0x7f && code <= 0x9f)

    if (!isControlCharacter && character.trim() !== '') {
      break
    }

    index += 1
  }

  if (SPREADSHEET_FORMULA_PREFIXES.has(value[index])) {
    return `'${value}`
  }

  return value
}

// An answer as readable text, as in the CSV export: file uploads as their
// URL, other answers as in email notifications
export function answerToText(answer: Answer): string {
  const value = answer.value
  let result = ''

  if (helper.isEmpty(value)) {
    return result
  }

  switch (answer?.kind) {
    case FieldKindEnum.FILE_UPLOAD:
      if (helper.isString(value)) {
        result = value
      } else if (helper.isObject(value)) {
        if (helper.isString(value.url)) {
          result = value.url
        } else {
          const prefix = value.urlPrefix || value.cdnUrlPrefix
          const key = value.key || value.cdnKey

          if (helper.isString(prefix) && helper.isString(key)) {
            result = `${prefix.replace(/\/+$/, '')}/${key.replace(/^\/+/, '')}`
          }
        }
      }
      break

    default:
      try {
        // Rating and opinion scale answers come back as numbers, whatever the declared type
        result = String(parsePlainAnswer(answer) ?? '')
      } catch {
        // Historical submissions may predate current validation. Treat a malformed answer as
        // an empty cell so one poisoned record cannot make the entire form unexportable.
        result = ''
      }
      break
  }

  return result
}

@Injectable()
export class ExportFileService {
  async csv(
    formFields: FormField[],
    selectedHiddenFields: HiddenField[],
    submissions: SubmissionModel[],
    withIp = false,
    withLanguage = false
  ): Promise<string> {
    const selectedFormFields = formFields
      .filter(field => !STATEMENT_FIELD_KINDS.includes(field.kind))
      .map(field => ({
        ...field,
        title: neutralizeSpreadsheetFormula(
          helper.isArray(field.title) ? htmlUtils.serialize(field.title) : String(field.title || '')
        )
      }))

    // Only forms that generate pseudonym IDs get the column, so other exports keep their layout
    const withPseudonymId = submissions.some(submission => helper.isValid(submission.pseudonymId))

    // Likewise, only forms where someone changed an answer get this column
    const withEdits = submissions.some(submission => submission.edits?.length > 0)

    const fields: FieldInfo<SubmissionModel>[] = [
      {
        label: FIELD_ID_KEY,
        value: submission => submission.id
      },
      ...(withPseudonymId
        ? [
            {
              label: PSEUDONYM_ID_KEY,
              value: (submission: SubmissionModel) => submission.pseudonymId || ''
            }
          ]
        : []),
      ...selectedFormFields.flatMap(field => {
        if (field.kind === FieldKindEnum.CHOICE_MATRIX) {
          return (field.properties?.matrixRows ?? []).map(row => ({
            label: neutralizeSpreadsheetFormula(`${field.title} — ${row.label}`),
            value: (submission: SubmissionModel) => {
              const answer = submission.answers.find(answer => answer.id === field.id)
              return answer
                ? neutralizeSpreadsheetFormula(
                    choiceMatrixAnswers(answer).find(value => value.rowId === row.id)
                      ?.columnLabel ?? ''
                  )
                : ''
            }
          }))
        }

        return [
          {
            label: field.title,
            value: (submission: SubmissionModel) => {
              const answer = submission.answers.find(answer => answer.id === field.id)
              return helper.isEmpty(answer)
                ? ''
                : neutralizeSpreadsheetFormula(answerToText(answer))
            }
          }
        ]
      }),
      ...selectedHiddenFields.map(hiddenField => ({
        label: neutralizeSpreadsheetFormula(hiddenField.name),
        value: (submission: SubmissionModel) => {
          const value = submission.hiddenFields.find(answer => answer.id === hiddenField.id)?.value

          return helper.isString(value) ? neutralizeSpreadsheetFormula(value) : value
        }
      })),
      {
        label: START_DATE_KEY,
        value: submission => (submission.startAt ? unixDate(submission.startAt).toISOString() : '')
      },
      {
        label: SUBMIT_DATE_KEY,
        value: submission => (submission.startAt ? unixDate(submission.endAt!).toISOString() : '')
      },
      ...(withIp
        ? [
            {
              label: IP_ADDRESS_KEY,
              value: (submission: SubmissionModel) => submission.ip || ''
            }
          ]
        : []),
      ...(withLanguage
        ? [
            {
              label: LANGUAGE_KEY,
              value: (submission: SubmissionModel) => submission.language || ''
            }
          ]
        : []),
      ...(withEdits
        ? [
            {
              label: EDITED_ANSWERS_KEY,
              // The questions whose answers were changed. A question can be gone from the form.
              value: (submission: SubmissionModel) =>
                neutralizeSpreadsheetFormula(
                  [
                    ...new Map(
                      (submission.edits ?? []).map(({ to }) => [
                        to.id,
                        selectedFormFields.find(field => field.id === to.id)?.title ?? to.title
                      ])
                    ).values()
                  ].join('; ')
                )
            }
          ]
        : [])
    ]

    return parseAsync(submissions, {
      fields
    })
  }
}
