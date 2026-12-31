import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { SubmissionIpLimitModel } from '@model'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { isValidEntityId } from '../../database/entity-id'
import { IpLimit, NewIpLimit, SubmissionIpLimitRepository } from './submission-ip-limit.repository'

function domain(row: SubmissionIpLimitModel) {
  if (!row) return null
  const { id, formId, ip, count, expiredAt } = row
  return { id, formId, ip, count, expiredAt }
}
@Injectable()
export class MongoSubmissionIpLimitRepository extends SubmissionIpLimitRepository {
  constructor(
    @InjectModel(SubmissionIpLimitModel.name) private readonly limits: Model<SubmissionIpLimitModel>
  ) {
    super()
  }
  async find(formId: string, ip: string) {
    return domain(await this.limits.findOne({ formId, ip }))
  }
  async rekey(formId: string, previousIp: string, ip: string) {
    try {
      return domain(
        await this.limits
          .findOneAndUpdate({ formId, ip: previousIp }, { ip }, { returnDocument: 'after' })
          .exec()
      )
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async update({ id, count, expiredAt }: IpLimit, values: Pick<NewIpLimit, 'count' | 'expiredAt'>) {
    if (!isValidEntityId(id, 'mongo')) return false
    const result = await this.limits.updateOne({ _id: id, count, expiredAt }, values)
    return result.matchedCount > 0
  }
  async release(formId: string, ip: string) {
    await this.limits.updateOne({ formId, ip, count: { $gt: 0 } }, { $inc: { count: -1 } })
  }
  async expired(now: number) {
    return (await this.limits.find({ expiredAt: { $lte: now, $gt: 0 } })).map(domain)
  }
  async create(data: NewIpLimit) {
    try {
      return (await this.limits.create(data)).id
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async deleteByIds(ids: string[]) {
    return (
      (
        await this.limits.deleteMany({
          _id: { $in: ids.filter(id => isValidEntityId(id, 'mongo')) }
        })
      ).deletedCount > 0
    )
  }
  async deleteInForms(formIds: string[]) {
    return (await this.limits.deleteMany({ formId: { $in: formIds } })).deletedCount > 0
  }
}
