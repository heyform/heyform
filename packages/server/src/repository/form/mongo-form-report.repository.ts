import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { FormReportModel, FormReportResponse } from '@model'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { isValidEntityId } from '../../database/entity-id'
import { FormReport, FormReportRepository } from './form-report.repository'

@Injectable()
export class MongoFormReportRepository extends FormReportRepository {
  constructor(@InjectModel(FormReportModel.name) private readonly reports: Model<FormReportModel>) {
    super()
  }

  async findByForm(formId: string) {
    const report = await this.reports.findOne({ formId })
    return report ? { id: report.id, formId, responses: report.responses } : null
  }

  async create(data: Omit<FormReport, 'id'>) {
    try {
      return (await this.reports.create(data)).id
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async update(id: string, responses: FormReportResponse[]) {
    if (!isValidEntityId(id, 'mongo')) return true
    return (await this.reports.updateOne({ _id: id }, { responses })).acknowledged
  }
}
