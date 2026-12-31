import { Injectable, NotFoundException } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { ApiKey, ApiKeySchema } from '../../model/api-key.model'
import {
  AgentChatModel,
  AgentChatSchema,
  IntegrationModel,
  IntegrationSchema,
  ThirdPartyOauthModel,
  UserActivityModel,
  UserModel,
  UserSocialAccountModel
} from '@model'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { isValidEntityId } from '../../database/entity-id'
import {
  NewOauth,
  NewSocialAccount,
  NewUser,
  SocialAccountRepository,
  SocialKind,
  ThirdPartyOauth,
  ThirdPartyOauthRepository,
  User,
  UserActivity,
  UserActivityRepository,
  UserRepository
} from './user.repository'

const valid = (id: string) => isValidEntityId(id, 'mongo')

function userDomain(doc: UserModel): User {
  const { _id, __v, ...fields } = doc.toObject()
  return { ...fields, id: doc.id, hasPublishedForm: doc.publishedFormAt > 0 }
}

@Injectable()
export class MongoUserRepository extends UserRepository {
  constructor(
    @InjectModel(UserModel.name) private readonly users: Model<UserModel>,
    @InjectModel(UserActivityModel.name) private readonly activities: Model<UserActivityModel>,
    @InjectModel(UserSocialAccountModel.name)
    private readonly accounts: Model<UserSocialAccountModel>
  ) {
    super()
  }

  async ensureIndexes() {
    await this.users.init()
  }

  async findAccountsSharingAnEmail() {
    const groups = await this.users.aggregate<{ ids: unknown[] }>([
      { $match: { email: { $gt: '' } } },
      { $group: { _id: '$email', ids: { $push: '$_id' }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } }
    ])
    return groups.map(group => group.ids.map(String))
  }

  async findById(id: string) {
    const doc = valid(id) && (await this.users.findById(id))
    return doc ? userDomain(doc) : null
  }

  async findByEmail(email: string) {
    const doc = await this.users.findOne({ email })
    return doc ? userDomain(doc) : null
  }

  async findAll(ids: string[]) {
    return (await this.users.find({ _id: { $in: ids.filter(valid) } })).map(userDomain)
  }

  async findDeletionScheduledBy(deadline: number) {
    return (
      await this.users.find({
        isDeletionScheduled: true,
        deletionScheduledAt: { $gt: 0, $lte: deadline }
      })
    ).map(userDomain)
  }

  async create(user: NewUser): Promise<string> {
    try {
      return (await new this.users(user).save()).id
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async update(id: string, changes: Partial<NewUser>) {
    if (!valid(id)) return true
    try {
      return (await this.users.updateOne({ _id: id }, changes)).acknowledged
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async delete(id: string) {
    if (!valid(id)) return false
    await this.users.db.model(ApiKey.name, ApiKeySchema).deleteMany({ ownerId: id })
    await this.users.db.model(AgentChatModel.name, AgentChatSchema).deleteMany({ userId: id })
    await this.activities.deleteMany({ userId: id })
    await this.accounts.deleteMany({ userId: id })
    return (await this.users.deleteOne({ _id: id })).deletedCount > 0
  }
}

@Injectable()
export class MongoUserActivityRepository extends UserActivityRepository {
  constructor(
    @InjectModel(UserActivityModel.name) private readonly activities: Model<UserActivityModel>
  ) {
    super()
  }

  async record(activity: UserActivity) {
    if (!valid(activity.userId)) throw new NotFoundException('User not found')
    await this.activities.create(activity)
  }
}

function socialDomain(doc: UserSocialAccountModel) {
  return doc ? { id: doc.id, kind: doc.kind, openId: doc.openId, userId: doc.userId } : null
}

@Injectable()
export class MongoSocialAccountRepository extends SocialAccountRepository {
  constructor(
    @InjectModel(UserSocialAccountModel.name)
    private readonly accounts: Model<UserSocialAccountModel>
  ) {
    super()
  }

  async findByOpenId(kind: SocialKind, openId: string) {
    return socialDomain(await this.accounts.findOne({ kind, openId }))
  }

  async findByUserId(userId: string, kind?: SocialKind) {
    if (!valid(userId)) return null
    return socialDomain(await this.accounts.findOne(kind ? { userId, kind } : { userId }))
  }

  async create(account: NewSocialAccount): Promise<string> {
    if (!valid(account.userId)) throw new NotFoundException('User not found')
    try {
      return (await this.accounts.create(account)).id
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async deleteByUserId(userId: string) {
    return valid(userId) && (await this.accounts.deleteMany({ userId })).deletedCount > 0
  }
}

function oauthDomain(doc: ThirdPartyOauthModel): ThirdPartyOauth | null {
  if (!doc) return null
  const { appId, openId, scope, user, tokens } = doc.toObject({ flattenMaps: true })
  return { id: doc.id, appId, openId, scope, user, tokens }
}

@Injectable()
export class MongoThirdPartyOauthRepository extends ThirdPartyOauthRepository {
  constructor(
    @InjectModel(ThirdPartyOauthModel.name) private readonly oauths: Model<ThirdPartyOauthModel>
  ) {
    super()
  }

  async findById(id: string) {
    return valid(id) ? oauthDomain(await this.oauths.findById(id)) : null
  }

  async findExpiringBy(appId: string, deadline: number) {
    return (await this.oauths.find({ appId, 'tokens.expiryDate': { $gt: 0, $lte: deadline } })).map(
      oauthDomain
    )
  }

  async findByAppAndOpenId(appId: string, openId: string) {
    return openId == null ? null : oauthDomain(await this.oauths.findOne({ appId, openId }))
  }

  async create(data: NewOauth): Promise<string> {
    try {
      return (await this.oauths.create({ ...data, scope: data.scope ?? '' })).id
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async update(id: string, changes: Partial<NewOauth>) {
    if (!valid(id)) return true
    try {
      return (
        await this.oauths.updateOne(
          { _id: id },
          { ...changes, scope: changes.scope === null ? '' : changes.scope }
        )
      ).acknowledged
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async upsert(
    appId: string,
    openId: string,
    scope: string,
    changes: Pick<NewOauth, 'user' | 'tokens'>
  ): Promise<string> {
    try {
      return (
        await this.oauths.findOneAndUpdate(
          // Older grants can store a null or missing scope. Prefer the canonical
          // grant when both forms exist, keeping existing integration IDs valid.
          { appId, openId, scope: scope || { $in: ['', null] } },
          { $set: { ...changes, scope: scope ?? '' } },
          { upsert: true, returnDocument: 'after', sort: { scope: -1 } }
        )
      ).id
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async delete(id: string) {
    if (!valid(id)) return false
    await this.oauths.db
      .model(IntegrationModel.name, IntegrationSchema)
      .updateMany({ thirdPartyOauthId: id }, { $set: { thirdPartyOauthId: null } })
    return (await this.oauths.deleteOne({ _id: id })).deletedCount > 0
  }
}
