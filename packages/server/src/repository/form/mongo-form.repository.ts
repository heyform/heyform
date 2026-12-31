import { FormField, FormStatusEnum } from '@heyform-inc/shared-types-enums'
import { Injectable, NotFoundException } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { timestamp } from '@heyform-inc/utils'
import {
  AgentChatModel,
  AgentChatSchema,
  FormAnalyticModel,
  FormAnalyticSchema,
  FormModel,
  FormReportModel,
  FormReportSchema,
  IntegrationModel,
  IntegrationRecordModel,
  IntegrationRecordSchema,
  IntegrationSchema,
  SubmissionIpLimitModel,
  SubmissionIpLimitSchema,
  SubmissionModel,
  SubmissionSchema
} from '@model'
import { ConditionalTranslationWrite, getUpdateQuery, literalSearchRegex } from '@utils'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { Form, FormFilter, FormPatch, FormRepository, NewForm } from './form.repository'

function domain(row: FormModel): Form {
  const result = row.toObject<Form & { _id: string }>({
    virtuals: true,
    flattenMaps: true,
    versionKey: false
  })
  delete result._id
  return result
}

@Injectable()
export class MongoFormRepository extends FormRepository {
  constructor(@InjectModel(FormModel.name) private readonly forms: Model<FormModel>) {
    super()
  }

  async findById(id: string, teamId?: string) {
    const row = await this.forms.findOne({
      _id: { $eq: id },
      ...(teamId === undefined ? {} : { teamId: { $eq: teamId } })
    })
    return row ? domain(row) : null
  }

  async list(filter: FormFilter) {
    const query: Record<string, unknown> = {}
    if (filter.ids) query._id = { $in: filter.ids }
    if (filter.teamIds) query.teamId = { $in: filter.teamIds }
    if (filter.projectIds) query.projectId = { $in: filter.projectIds }
    if (filter.status !== undefined) query.status = filter.status
    if (filter.keyword !== undefined) query.name = literalSearchRegex(filter.keyword)
    if (filter.expiredAt !== undefined) query.retentionAt = { $gt: 0, $lte: filter.expiredAt }
    const rows = this.forms.find(query)
    if (filter.recentFirst) rows.sort({ updatedAt: -1 })
    if (filter.limit) rows.limit(filter.limit)
    return (await rows).map(domain)
  }

  async count(teamId?: string) {
    return this.forms.countDocuments(teamId === undefined ? {} : { teamId })
  }

  async counts(group: 'teamId' | 'projectId', ids: string[]) {
    return this.forms.aggregate<{ _id: string; count: number }>([
      { $match: { [group]: { $in: ids } } },
      { $group: { _id: '$' + group, count: { $sum: 1 } } }
    ])
  }

  async create({ id, ...data }: NewForm) {
    try {
      return (await this.forms.create({ ...data, _id: id })).id
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async update(ids: string[], patch: FormPatch) {
    const updates: Record<string, unknown> = { ...patch.values }
    for (const key of ['settings', 'themeSettings'] as const) {
      for (const [name, value] of Object.entries(patch[key] || {}))
        updates[key + '.' + name] = value
    }
    if (patch.removeLanguages)
      updates.$pull = { 'settings.languages': { $in: patch.removeLanguages } }
    if (patch.revokeStripe) updates.$unset = { stripeAccount: 1 }
    for (const { language, path, value } of patch.translations || [])
      updates[['translations', language, ...path].join('.')] = value
    const result = await this.forms.updateMany(
      {
        _id: { $in: ids },
        purgeStarted: { $ne: true },
        ...(patch.expectedVersion !== undefined && {
          version: patch.expectedVersion,
          status: FormStatusEnum.NORMAL
        })
      },
      updates
    )
    if (patch.expectedVersion !== undefined && !result.matchedCount) return false
    if (patch.values?.status === FormStatusEnum.NORMAL && result.matchedCount === 0) {
      throw new NotFoundException('Form not found')
    }
    return result.acknowledged
  }

  async writeTranslations(id: string, language: string, changes: ConditionalTranslationWrite) {
    const conditions: Record<string, unknown> = { _id: id }
    const updates: Record<string, unknown> = {}
    const comparisons = []
    for (const { path, value, expected } of changes) {
      const key = ['translations', language, ...path].join('.')
      updates[key] = value
      if (expected === undefined) conditions[key] = { $exists: false }
      else comparisons.push({ $eq: ['$' + key, { $literal: expected }] })
    }
    if (comparisons.length) conditions.$expr = { $and: comparisons }
    const { acknowledged, matchedCount } = await this.forms.updateOne(conditions, updates)
    return { acknowledged, matchedCount }
  }

  async migrateLegacyPassword(id: string, oldPassword: string, password: string) {
    return (
      (
        await this.forms.updateOne(
          { _id: id, 'settings.password': oldPassword },
          { $set: { 'settings.password': password } }
        )
      ).modifiedCount === 1
    )
  }

  async deleteTrashed(ids: string[]) {
    let deleted = false
    for (const id of ids) {
      // Standalone Mongo has no multi-document transactions. Claim the form before
      // touching its children and leave it eligible for scheduled retry after a crash.
      const claim = await this.forms.updateOne(
        { _id: id, status: FormStatusEnum.TRASH },
        { $set: { purgeStarted: true, retentionAt: timestamp() } }
      )
      if (!claim.matchedCount) continue
      const db = this.forms.db
      await db
        .model(IntegrationRecordModel.name, IntegrationRecordSchema)
        .deleteMany({ formId: id })
      await db.model(IntegrationModel.name, IntegrationSchema).deleteMany({ formId: id })
      await db.model(SubmissionModel.name, SubmissionSchema).deleteMany({ formId: id })
      await db
        .model(SubmissionIpLimitModel.name, SubmissionIpLimitSchema)
        .deleteMany({ formId: id })
      await db.model(FormAnalyticModel.name, FormAnalyticSchema).deleteMany({ formId: id })
      await db.model(FormReportModel.name, FormReportSchema).deleteMany({ formId: id })
      await db.model(AgentChatModel.name, AgentChatSchema).deleteMany({ formId: id })
      const result = await this.forms.deleteOne({ _id: id, purgeStarted: true })
      if (result.deletedCount) deleted = true
    }
    return deleted
  }

  async createField(id: string, field: FormField) {
    return (await this.forms.updateOne({ _id: id }, { $push: { fields: field } })).acknowledged
  }

  async updateField(id: string, fieldId: string, updates: Record<string, unknown>) {
    return (
      await this.forms.updateOne(
        { _id: id, 'fields.id': fieldId },
        { $set: getUpdateQuery(updates, 'fields.$') }
      )
    ).acknowledged
  }

  async deleteField(id: string, fieldId: string) {
    return (await this.forms.updateOne({ _id: id }, { $pull: { fields: { id: fieldId } } }))
      .acknowledged
  }
}
