import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { ApiKey } from '../model/api-key.model'
import { timestamp } from '@heyform-inc/utils'

function activeKey() {
  return { revokedAt: null, $or: [{ expiresAt: null }, { expiresAt: { $gt: timestamp() } }] }
}

@Injectable()
export class ApiKeyStore {
  constructor(@InjectModel(ApiKey.name) private readonly model: Model<ApiKey>) {}

  listOwned(ownerId: string) {
    return this.model.find({ ownerId }).sort({ createdAt: -1, _id: -1 })
  }

  create(key: Partial<ApiKey>) {
    return this.model.create(key)
  }

  findActiveOwned(ownerId: string, id: string) {
    return this.model.findOne({ ownerId, _id: id, ...activeKey() }).select('+tokenHash')
  }

  updateActive(ownerId: string, id: string, values: Partial<ApiKey>, expectedHash?: string) {
    const filter = {
      ownerId,
      _id: id,
      ...activeKey(),
      ...(expectedHash === undefined ? {} : { tokenHash: expectedHash })
    }
    return this.model.findOneAndUpdate(filter, { $set: values }, { new: true })
  }

  deleteOwned(ownerId: string, id: string) {
    return this.model.deleteOne({ ownerId, _id: id })
  }

  findActiveByHash(tokenHash: string) {
    return this.model.findOne({ tokenHash, ...activeKey() })
  }
}
