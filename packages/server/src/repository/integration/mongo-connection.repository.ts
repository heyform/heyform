import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { IntegrationConnectionModel, IntegrationConnectionStatusEnum } from '@model'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { isValidEntityId } from '../../database/entity-id'
import {
  ConnectionRepository,
  ConnectionUpdates,
  IntegrationRepository,
  NewConnection
} from './integration.repository'

function domain(doc: IntegrationConnectionModel) {
  const {
    teamId,
    provider,
    accountId,
    accountEmail,
    accountName,
    scopes,
    tokens,
    tokenVersion,
    status,
    statusReason,
    createdBy,
    createdAt
  } = doc.toObject({ flattenMaps: true })
  return {
    id: String(doc.id),
    teamId,
    provider,
    accountId,
    accountEmail,
    accountName,
    scopes,
    tokens,
    tokenVersion,
    status,
    statusReason,
    createdBy,
    createdAt
  }
}

/**
 * Storage for the OAuth2 accounts a team has connected. Token logic lives in
 * IntegrationAuthService.
 */
@Injectable()
export class MongoConnectionRepository extends ConnectionRepository {
  constructor(
    @InjectModel(IntegrationConnectionModel.name)
    private readonly connectionModel: Model<IntegrationConnectionModel>,
    private readonly integrations: IntegrationRepository
  ) {
    super()
  }

  async findById(id: string) {
    if (!isValidEntityId(id, 'mongo')) return null
    const doc = await this.connectionModel.findById(id)
    return doc && domain(doc)
  }

  async findAccount(teamId: string, provider: string, accountId: string) {
    const doc = await this.connectionModel.findOne({ teamId, provider, accountId })
    return doc && domain(doc)
  }

  async findAllInTeam(teamId: string, provider?: string) {
    return (
      await this.connectionModel
        .find({ teamId, ...(provider ? { provider } : {}) })
        .sort({ createdAt: 1, _id: 1 })
    ).map(domain)
  }

  async create(connection: NewConnection): Promise<string> {
    try {
      return String((await this.connectionModel.create(connection)).id)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  /**
   * Stores new tokens from connecting the account again, and makes the
   * connection active.
   */
  async reconnect(id: string, updates: ConnectionUpdates): Promise<void> {
    if (!isValidEntityId(id, 'mongo')) return
    await this.connectionModel.updateOne(
      { _id: id },
      {
        $set: { ...updates, status: IntegrationConnectionStatusEnum.ACTIVE },
        $unset: { statusReason: 1 },
        $inc: { tokenVersion: 1 }
      }
    )
  }

  /**
   * Stores refreshed tokens, unless they changed since `tokenVersion` was read
   * (another refresh or a reconnect won). Returns whether they were stored.
   */
  async updateTokens(
    id: string,
    tokenVersion: number,
    tokens: Record<string, any>
  ): Promise<boolean> {
    if (!isValidEntityId(id, 'mongo')) return false
    const result = await this.connectionModel.updateOne(
      { _id: id, tokenVersion },
      { $set: { tokens }, $inc: { tokenVersion: 1 } }
    )
    return result.modifiedCount > 0
  }

  /**
   * Marks the connection as needing reconnection, unless its tokens changed
   * since `tokenVersion` was read. Returns whether it was marked.
   */
  async markNeedsReconnect(id: string, tokenVersion: number, reason: string): Promise<boolean> {
    if (!isValidEntityId(id, 'mongo')) return false
    const result = await this.connectionModel.updateOne(
      { _id: id, tokenVersion },
      { $set: { status: IntegrationConnectionStatusEnum.NEEDS_RECONNECT, statusReason: reason } }
    )
    return result.modifiedCount > 0
  }

  // Whether a connection other than `exceptId` holds the same account
  async accountConnectedElsewhere(
    provider: string,
    accountId: string,
    exceptId: string
  ): Promise<boolean> {
    return !!(await this.connectionModel.exists({
      provider,
      accountId,
      ...(isValidEntityId(exceptId, 'mongo') && { _id: { $ne: exceptId } })
    }))
  }

  async delete(id: string): Promise<boolean> {
    if (!isValidEntityId(id, 'mongo')) return false
    await this.integrations.detachConnection(id)
    const result = await this.connectionModel.deleteOne({ _id: id })
    return (result.deletedCount ?? 0) > 0
  }
  async listTokens() {
    return (await this.connectionModel.find({}).select('tokens tokenVersion')).map(doc => ({
      id: String(doc.id),
      tokens: doc.toObject({ flattenMaps: true }).tokens,
      tokenVersion: doc.tokenVersion
    }))
  }
}
