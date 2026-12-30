import { BadRequestException, Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { AIModelModel, AIProviderModel } from '@model'

import { isValidEntityId } from '../../database/entity-id'
import { AIModelChoice, AIProviderRecord, AIProviderRepository } from './ai-provider.repository'

@Injectable()
export class MongoAIProviderRepository extends AIProviderRepository {
  constructor(
    @InjectModel(AIProviderModel.name) private readonly rows: Model<AIProviderModel>,
    @InjectModel(AIModelModel.name) private readonly models: Model<AIModelModel>
  ) {
    super()
  }

  async findAll(teamId: string) {
    return (await this.rows.find({ teamId }).sort({ _id: 1 })).map(
      ({ provider, baseUrl, apiKey }) => ({ provider, baseUrl, apiKey })
    )
  }

  async save(teamId: string, { provider, ...values }: AIProviderRecord) {
    await this.rows.updateOne({ teamId, provider }, values, { upsert: true })
  }

  async delete(teamId: string, provider: string) {
    const { deletedCount } = await this.rows.deleteOne({ teamId, provider })
    await this.models.deleteMany({ teamId, provider })
    return deletedCount > 0
  }

  async findModels(teamId: string) {
    return (await this.models.find({ teamId }).sort({ _id: 1 })).map(
      ({ feature, provider, modelId, modelName }) => ({ feature, provider, modelId, modelName })
    )
  }

  async selectModel(teamId: string, { feature, ...values }: AIModelChoice) {
    // The service holds the membership lock across this check and the write.
    if (!(await this.rows.exists({ teamId, provider: values.provider }))) {
      throw new BadRequestException('Connect this AI provider first')
    }
    await this.models.updateOne({ teamId, feature }, values, { upsert: true })
  }

  async clearModel(teamId: string, feature: string) {
    return (await this.models.deleteOne({ teamId, feature })).deletedCount > 0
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
