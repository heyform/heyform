import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import {
  IntegrationModel,
  IntegrationRecordModel,
  IntegrationRecordStatusEnum as RecordStatus,
  IntegrationStatusEnum as Status
} from '@model'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { isValidEntityId } from '../../database/entity-id'
import {
  IntegrationRecord,
  IntegrationRepository,
  IntegrationSettings,
  NewIntegration,
  NewRecord
} from './integration.repository'

function integration(doc: IntegrationModel) {
  const { formId, appId, status, apiKey, apiKeyHint, connectionId, thirdPartyOauthId, config } =
    doc.toObject({ flattenMaps: true })
  return {
    id: String(doc.id),
    formId,
    appId,
    status,
    apiKey,
    apiKeyHint,
    connectionId,
    thirdPartyOauthId,
    config
  }
}
function record(doc: IntegrationRecordModel) {
  const {
    formId,
    appId,
    integrationId,
    submissionId,
    status,
    attempt,
    maxAttempts,
    willRetry,
    error,
    createdAt
  } = doc
  return {
    id: String(doc.id),
    formId,
    appId,
    integrationId,
    submissionId,
    status,
    attempt,
    maxAttempts,
    willRetry,
    error,
    createdAt
  }
}

@Injectable()
export class MongoIntegrationRepository extends IntegrationRepository {
  constructor(
    @InjectModel(IntegrationModel.name) private readonly integrations: Model<IntegrationModel>,
    @InjectModel(IntegrationRecordModel.name)
    private readonly records: Model<IntegrationRecordModel>
  ) {
    super()
  }
  async findById(id: string) {
    if (!isValidEntityId(id, 'mongo')) return null
    const doc = await this.integrations.findById(id)
    return doc && integration(doc)
  }
  async findInForm(formId: string, apps?: string[], statuses?: Status[]) {
    return (
      await this.integrations.find({
        formId,
        ...(apps && { appId: { $in: apps } }),
        ...(statuses && { status: { $in: statuses } })
      })
    ).map(integration)
  }
  async findByConnections(ids: string[]) {
    return (await this.integrations.find({ connectionId: { $in: ids } })).map(integration)
  }
  async create(input: NewIntegration) {
    try {
      return String((await this.integrations.create(input)).id)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async update(id: string, updates: IntegrationSettings) {
    if (!isValidEntityId(id, 'mongo')) return false
    return (await this.integrations.updateOne({ _id: id }, updates)).matchedCount > 0
  }
  async markConnectionNeedsReconnect(id: string) {
    await this.integrations.updateMany(
      { connectionId: id, status: Status.ACTIVE },
      { status: Status.NEEDS_RECONNECT }
    )
  }
  async detachConnection(id: string) {
    await this.markConnectionNeedsReconnect(id)
    await this.integrations.updateMany({ connectionId: id }, { $unset: { connectionId: 1 } })
  }
  async delete(formId: string, appId: string) {
    const result = await this.integrations.deleteOne({ formId, appId })
    await this.records.deleteMany({ formId, appId })
    return result.deletedCount > 0
  }
  async listApiKeys() {
    return (await this.integrations.find({ apiKey: { $ne: null } }).select('apiKey')).map(doc => ({
      id: String(doc.id),
      apiKey: doc.apiKey
    }))
  }
  async replaceApiKey(id: string, previous: string, apiKey: string) {
    return (
      isValidEntityId(id, 'mongo') &&
      (await this.integrations.updateOne({ _id: id, apiKey: previous }, { apiKey })).modifiedCount >
        0
    )
  }
  async addRecord(input: NewRecord) {
    try {
      await this.records.create(input)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async countWaiting(id: string, except?: string) {
    return this.records.countDocuments({
      integrationId: id,
      status: RecordStatus.WAITING,
      ...(except && { submissionId: { $ne: except } })
    })
  }
  async listWaiting(id: string) {
    return (
      await this.records
        .find({ integrationId: id, status: RecordStatus.WAITING })
        .sort({ createdAt: 1, _id: 1 })
    ).map(record)
  }
  async claimWaiting(id: string) {
    if (!isValidEntityId(id, 'mongo')) return null
    const doc = await this.records.findOneAndDelete(
      { _id: id, status: RecordStatus.WAITING },
      { includeResultMetadata: false }
    )
    return doc && record(doc)
  }
  async restoreWaiting({ id, ...fields }: IntegrationRecord) {
    try {
      await this.records.create({ _id: id, ...fields })
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async recentRecords(id: string, limit: number) {
    return (
      await this.records.find({ integrationId: id }).sort({ createdAt: -1, _id: -1 }).limit(limit)
    ).map(record)
  }
  async expireRecords(_cutoff: Date) {
    /* MongoDB's partial TTL index expires settled attempts. */
  }
}
