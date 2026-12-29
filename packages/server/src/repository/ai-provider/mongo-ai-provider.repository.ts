import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { AIProviderModel } from '@model'

import { isValidEntityId } from '../../database/entity-id'
import { AIProviderRecord, AIProviderRepository } from './ai-provider.repository'

@Injectable()
export class MongoAIProviderRepository extends AIProviderRepository {
  constructor(@InjectModel(AIProviderModel.name) private readonly rows: Model<AIProviderModel>) {
    super()
  }

  async findAll(teamId: string) {
    return (await this.rows.find({ teamId }).sort({ _id: 1 })).map(
      ({ provider, baseUrl, apiKey, modelId }) => ({ provider, baseUrl, apiKey, modelId })
    )
  }

  async save(teamId: string, { provider, ...values }: AIProviderRecord) {
    await this.rows.updateOne({ teamId, provider }, values, { upsert: true })
  }

  async select(teamId: string, provider: string, modelId: string) {
    await this.rows.updateMany({ teamId, provider: { $ne: provider } }, { modelId: null })
    await this.rows.updateOne({ teamId, provider }, { modelId })
  }

  async delete(teamId: string, provider: string) {
    return (await this.rows.deleteOne({ teamId, provider })).deletedCount > 0
  }

  async listApiKeys() {
    return (await this.rows.find({ apiKey: { $ne: null } }).select('apiKey')).map(
      ({ id, apiKey }) => ({ id, apiKey })
    )
  }

  async replaceApiKey(id: string, previous: string, apiKey: string) {
    return (
      isValidEntityId(id, 'mongo') &&
      (await this.rows.updateOne({ _id: id, apiKey: previous }, { apiKey })).modifiedCount > 0
    )
  }
}
