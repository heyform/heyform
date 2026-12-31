import {
  Answer,
  SubmissionCategoryEnum,
  SubmissionStatusEnum
} from '@heyform-inc/shared-types-enums'
import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { helper } from '@heyform-inc/utils'
import { IntegrationRecordModel, IntegrationRecordSchema, SubmissionModel } from '@model'
import { ChoiceLimit, getUpdateQuery } from '@utils'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { isValidEntityId } from '../../database/entity-id'
import {
  AnswerEditor,
  AnswerGroup,
  FindSubmissionOptions,
  NewSubmission,
  Submission,
  SubmissionAnswerPage,
  SubmissionRepository,
  UpdateCategoryOptions
} from './submission.repository'

function domain(row: SubmissionModel): Submission {
  const value = row.toObject()
  return { ...value, id: row.id, _id: row.id, edits: value.edits ?? [] }
}

// Matches a submission's answer to a field; otherOnly keeps answers with typed "Other" text.
function answerMatch(fieldId: string, otherOnly: boolean) {
  return {
    $elemMatch: {
      id: fieldId,
      ...(otherOnly && { 'value.other': { $type: 'string', $ne: '' } })
    }
  }
}

function publicFilter({
  formId,
  category,
  labelId,
  beforeId,
  submittedFrom,
  submittedBefore
}: FindSubmissionOptions) {
  const conditions: Record<string, any> = {
    formId: { $eq: formId },
    status: SubmissionStatusEnum.PUBLIC
  }

  if (beforeId !== undefined) {
    conditions._id = isValidEntityId(beforeId, 'mongo') ? { $lt: beforeId } : { $in: [] }
  }

  if (helper.isValid(category)) {
    conditions.category = { $eq: category }
  }

  if (helper.isValid(labelId)) {
    conditions.labels = { $eq: labelId }
  }

  if (submittedFrom !== undefined || submittedBefore !== undefined) {
    conditions.endAt = {
      ...(submittedFrom !== undefined && { $gte: submittedFrom }),
      ...(submittedBefore !== undefined && { $lt: submittedBefore })
    }
  }

  return conditions
}

@Injectable()
export class MongoSubmissionRepository extends SubmissionRepository {
  constructor(
    @InjectModel(SubmissionModel.name) private readonly submissionModel: Model<SubmissionModel>
  ) {
    super()
  }
  async findById(id: string): Promise<Submission | null> {
    if (!isValidEntityId(id, 'mongo')) return null
    const row = await this.submissionModel.findById(id)
    return row ? domain(row) : null
  }

  async findByFormId(formId: string, submissionId: string): Promise<Submission | null> {
    if (!isValidEntityId(submissionId, 'mongo')) return null
    const row = await this.submissionModel.findOne({
      _id: submissionId,
      formId
    })
    return row ? domain(row) : null
  }

  async findAll(options: FindSubmissionOptions): Promise<Submission[]> {
    const { page = 1, limit = 30, withIp = false } = options
    const rows = await this.submissionModel
      .find(publicFilter(options))
      .select(withIp ? {} : { ip: 0 })
      .skip((page - 1) * limit)
      .limit(limit)
      .sort({
        _id: -1
      })
    return rows.map(domain)
  }

  async countAllWithFieldId(formId: string, fieldId: string, otherOnly = false): Promise<number> {
    return this.submissionModel.countDocuments({
      formId,
      answers: answerMatch(fieldId, otherOnly),
      status: SubmissionStatusEnum.PUBLIC
    })
  }

  async findAllWithFieldId(
    formId: string,
    fieldId: string,
    page = 1,
    limit = 30,
    otherOnly = false
  ): Promise<SubmissionAnswerPage[]> {
    const answers = answerMatch(fieldId, otherOnly)
    const projections = {
      id: 1,
      answers,
      endAt: 1
    }
    const conditions: Record<string, any> = {
      formId,
      answers,
      status: SubmissionStatusEnum.PUBLIC
    }

    const rows = await this.submissionModel
      .find(conditions)
      .select(projections)
      .skip((page - 1) * limit)
      .limit(limit)
      .sort({
        endAt: -1,
        _id: -1
      })
    return rows.map(({ id, answers, endAt }) => ({ id, answers, endAt }))
  }

  async findAllGroupInFieldIds(
    formId: string,
    fieldIds: string[],
    limit = 10
  ): Promise<AnswerGroup[]> {
    if (!fieldIds.length || limit < 1) return []

    const groups = await Promise.all(
      [...new Set(fieldIds)].map(async fieldId => {
        const answers = await this.submissionModel.aggregate<AnswerGroup['answers'][number]>([
          { $match: { ...publicFilter({ formId }), 'answers.id': fieldId } },
          { $sort: { endAt: -1, _id: -1 } },
          { $limit: limit },
          { $unwind: '$answers' },
          { $match: { 'answers.id': fieldId } },
          // One submission can contain multiple answers to the same field.
          { $limit: limit },
          {
            $project: {
              _id: 0,
              submissionId: { $toString: '$_id' },
              kind: '$answers.kind',
              value: '$answers.value',
              endAt: 1
            }
          }
        ])
        return { _id: fieldId, answers }
      })
    )
    return groups.filter(group => group.answers.length > 0)
  }

  public async count(options: FindSubmissionOptions): Promise<number> {
    return this.submissionModel.countDocuments(publicFilter(options))
  }

  public countAll(formIds: string[], createdSince?: Date): Promise<number> {
    return this.submissionModel.countDocuments({
      formId: {
        $in: formIds
      },
      ...(createdSince && { createdAt: { $gte: createdSince } })
    })
  }

  public async countInForms(formIds: string[]): Promise<{ _id: string; count: number }[]> {
    return this.submissionModel
      .aggregate<{ _id: string; count: number }>([
        {
          $match: {
            formId: {
              $in: formIds
            }
          }
        },
        {
          $group: {
            _id: `$formId`,
            count: {
              $sum: 1
            }
          }
        }
      ])
      .exec()
  }

  public async create(submission: NewSubmission): Promise<string> {
    try {
      return (await this.submissionModel.create(submission)).id
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  public async countByChoices(
    formId: string,
    choiceLimits: ChoiceLimit[]
  ): Promise<Record<string, number>> {
    const fieldIds = Array.from(new Set(choiceLimits.map(row => row.fieldId)))
    const choiceIds = Array.from(new Set(choiceLimits.map(row => row.choiceId)))

    const rows: Array<{ _id: { f: string; c: string }; count: number }> =
      await this.submissionModel.aggregate([
        {
          $match: {
            formId,
            category: { $ne: SubmissionCategoryEnum.SPAM },
            // Uses the { formId, answers.id, answers.value.value } index
            answers: { $elemMatch: { id: { $in: fieldIds }, 'value.value': { $in: choiceIds } } }
          }
        },
        { $unwind: '$answers' },
        { $match: { 'answers.id': { $in: fieldIds } } },
        { $unwind: '$answers.value.value' },
        { $match: { 'answers.value.value': { $in: choiceIds } } },
        {
          $group: {
            _id: { f: '$answers.id', c: '$answers.value.value' },
            count: { $sum: 1 }
          }
        }
      ])

    return Object.fromEntries(rows.map(row => [`${row._id.f}:${row._id.c}`, row.count]))
  }

  public async maskAsPrivate(formId: string, submissionIds?: string[]): Promise<boolean> {
    const conditions: any = {
      formId
    }

    if (submissionIds) {
      conditions._id = {
        $in: submissionIds.filter(id => isValidEntityId(id, 'mongo'))
      }
    }

    const result = await this.submissionModel.updateOne(conditions, {
      status: SubmissionStatusEnum.PRIVATE
    })
    return result.matchedCount > 0
  }

  public async deleteByIds(formId: string, submissionIds?: string[]): Promise<boolean> {
    const conditions: any = {
      formId
    }

    if (submissionIds) {
      conditions._id = {
        $in: submissionIds.filter(id => isValidEntityId(id, 'mongo'))
      }
    }

    await this.submissionModel.db
      .model(IntegrationRecordModel.name, IntegrationRecordSchema)
      .deleteMany({ formId, ...(submissionIds && { submissionId: conditions._id }) })
    const result = await this.submissionModel.deleteMany(conditions)
    return (result.deletedCount ?? 0) > 0
  }

  public async deleteAll(formId: string | string[]): Promise<boolean> {
    const conditions: Record<string, any> = {
      formId
    }

    if (helper.isValidArray(formId)) {
      conditions.formId = {
        $in: formId as string[]
      }
    }

    await this.submissionModel.db
      .model(IntegrationRecordModel.name, IntegrationRecordSchema)
      .deleteMany(conditions)
    const result = await this.submissionModel.deleteMany(conditions)
    return (result.deletedCount ?? 0) > 0
  }

  async deletePrivateBefore(endAt: number) {
    const expired = { status: SubmissionStatusEnum.PRIVATE, endAt: { $lt: endAt } }
    const records = this.submissionModel.db.model(
      IntegrationRecordModel.name,
      IntegrationRecordSchema
    )
    // Match SQL's cascade without loading the entire backlog into memory.
    await this.submissionModel
      .find(expired, { _id: 1 })
      .cursor()
      .eachAsync(
        async rows => {
          const ids = rows.map(row => row.id)
          await records.deleteMany({ submissionId: { $in: ids } })
          await this.submissionModel.deleteMany({ ...expired, _id: { $in: ids } })
        },
        { batchSize: 1000 }
      )
  }

  public async updateCategory({
    formId,
    submissionIds,
    category
  }: UpdateCategoryOptions): Promise<boolean> {
    const result = await this.submissionModel.updateMany(
      {
        formId,
        _id: {
          $in: submissionIds.filter(id => isValidEntityId(id, 'mongo'))
        }
      },
      {
        category
      }
    )
    return result.matchedCount > 0
  }

  async findByIds(formId: string, submissionIds: string[]): Promise<Submission[]> {
    const conditions: Record<string, any> = {
      formId,
      _id: {
        $in: submissionIds.filter(id => isValidEntityId(id, 'mongo'))
      },
      status: SubmissionStatusEnum.PUBLIC
    }
    const rows = await this.submissionModel.find(conditions)
    return rows.map(domain)
  }

  async editAnswer(submissionId: string, answer: Answer, editor: AnswerEditor): Promise<boolean> {
    if (!isValidEntityId(submissionId, 'mongo')) return false
    const { kind, properties = {}, value = null } = answer
    const added = { $literal: { ...answer, properties, value } }
    // One update reads the old answer and records it, so no edit can slip in between. $literal
    // keeps text that starts with "$" from being read as an expression.
    const index = { $indexOfArray: ['$answers.id', { $literal: answer.id }] }
    const result = await this.submissionModel.updateOne(
      { _id: submissionId },
      [
        {
          $set: {
            edits: {
              $concatArrays: [
                { $ifNull: ['$edits', []] },
                [
                  {
                    from: {
                      $cond: [{ $lt: [index, 0] }, null, { $arrayElemAt: ['$answers', index] }]
                    },
                    to: added,
                    ...editor
                  }
                ]
              ]
            },
            answers: {
              $cond: [
                { $lt: [index, 0] },
                { $concatArrays: ['$answers', [added]] },
                {
                  $map: {
                    input: { $range: [0, { $size: '$answers' }] },
                    as: 'position',
                    in: {
                      $let: {
                        vars: { current: { $arrayElemAt: ['$answers', '$$position'] } },
                        in: {
                          $cond: [
                            { $eq: ['$$position', index] },
                            {
                              $mergeObjects: [
                                '$$current',
                                { $literal: { kind, properties, value } }
                              ]
                            },
                            '$$current'
                          ]
                        }
                      }
                    }
                  }
                }
              ]
            }
          }
        }
      ],
      { updatePipeline: true }
    )
    return result.matchedCount > 0
  }

  async countEdited(formId: string): Promise<number> {
    return this.submissionModel.countDocuments({
      ...publicFilter({ formId }),
      'edits.0': { $exists: true }
    })
  }

  async updateAnswer(submissionId: string, answer: Answer): Promise<boolean> {
    const updates = {
      kind: answer.kind,
      properties: answer.properties,
      value: answer.value
    }

    if (!isValidEntityId(submissionId, 'mongo')) return false
    const result = await this.submissionModel.updateOne(
      {
        _id: submissionId,
        'answers.id': answer.id
      },
      {
        $set: getUpdateQuery(updates, 'answers.$', false)
      }
    )
    // Acknowledged even when nothing matched, e.g. the submission was deleted meanwhile
    return result.matchedCount > 0
  }

  async analytic(formId: string, startAt: number, endAt: number) {
    return this.submissionModel.aggregate([
      {
        $match: {
          formId: formId,
          startAt: { $gte: startAt },
          endAt: { $lte: endAt }
        }
      },
      {
        $group: {
          _id: null,
          avgAverageTime: {
            $avg: { $subtract: ['$endAt', '$startAt'] }
          },
          avgSubmissionCount: { $sum: 1 }
        }
      }
    ])
  }
}
