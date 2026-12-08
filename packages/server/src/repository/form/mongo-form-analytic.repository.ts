import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { FormAnalyticModel } from '@model'

import { FormAnalyticRepository } from './form-analytic.repository'

@Injectable()
export class MongoFormAnalyticRepository extends FormAnalyticRepository {
  constructor(
    @InjectModel(FormAnalyticModel.name) private readonly analytics: Model<FormAnalyticModel>
  ) {
    super()
  }

  async averageVisits(formId: string, start: Date, end: Date) {
    const [row] = await this.analytics.aggregate([
      { $match: { formId, createdAt: { $gte: start, $lte: end } } },
      { $group: { _id: null, average: { $avg: '$totalVisits' } } }
    ])
    return row?.average ?? 0
  }

  async incrementVisits(formId: string, start: Date, end: Date) {
    await this.analytics.updateOne(
      { formId, createdAt: { $gte: start, $lte: end } },
      { $inc: { totalVisits: 1 }, $setOnInsert: { formId } },
      { upsert: true }
    )
  }

  async delete(formIds: string[]) {
    return (await this.analytics.deleteMany({ formId: { $in: formIds } })).deletedCount > 0
  }
}
