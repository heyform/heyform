import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { ApiKey } from '../../model/api-key.model'
import { timestamp } from '@heyform-inc/utils'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { isValidEntityId } from '../../database/entity-id'
import { ApiKeyRepository, ApiKeyUpdate, NewApiKey } from './api-key.repository'

function activeKey() {
  return { revokedAt: null, $or: [{ expiresAt: null }, { expiresAt: { $gt: timestamp() } }] }
}

function domain(key: ApiKey) {
  const {
    id,
    ownerId,
    name,
    scopes,
    workspaceAccess,
    workspaceIds,
    createdAt,
    expiresAt,
    revokedAt,
    tokenPrefix,
    tokenSuffix,
    tokenHash
  } = key
  return {
    id: String(id),
    ownerId,
    name,
    scopes,
    workspaceAccess,
    workspaceIds,
    createdAt,
    expiresAt,
    revokedAt,
    tokenPrefix,
    tokenSuffix,
    ...(tokenHash ? { tokenHash } : {})
  }
}

@Injectable()
export class MongoApiKeyRepository extends ApiKeyRepository {
  constructor(@InjectModel(ApiKey.name) private readonly model: Model<ApiKey>) {
    super()
  }

  async listOwned(ownerId: string) {
    return (await this.model.find({ ownerId }).sort({ createdAt: -1, _id: -1 })).map(domain)
  }

  async create(key: NewApiKey) {
    try {
      return domain(await this.model.create(key))
    } catch (err) {
      throw toDuplicateKeyError(err) ?? err
    }
  }

  async findActiveOwned(ownerId: string, id: string) {
    if (!isValidEntityId(id, 'mongo')) return null
    const key = await this.model.findOne({ ownerId, _id: id, ...activeKey() }).select('+tokenHash')
    return key && domain(key)
  }

  async updateActive(ownerId: string, id: string, values: ApiKeyUpdate, expectedHash?: string) {
    if (!isValidEntityId(id, 'mongo')) return null
    const filter = {
      ownerId,
      _id: id,
      ...activeKey(),
      ...(expectedHash === undefined ? {} : { tokenHash: expectedHash })
    }
    try {
      const key = await this.model.findOneAndUpdate(
        filter,
        { $set: values },
        { returnDocument: 'after' }
      )
      return key && domain(key)
    } catch (err) {
      throw toDuplicateKeyError(err) ?? err
    }
  }

  async deleteOwned(ownerId: string, id: string) {
    if (!isValidEntityId(id, 'mongo')) return { deletedCount: 0 }
    return this.model.deleteOne({ ownerId, _id: id })
  }

  async findActiveByHash(tokenHash: string) {
    const key = await this.model.findOne({ tokenHash, ...activeKey() })
    return key && domain(key)
  }
}
