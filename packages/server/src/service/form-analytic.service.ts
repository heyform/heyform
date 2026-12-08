import { Injectable } from '@nestjs/common'

import { RedisService } from './redis.service'
import { SubmissionService } from './submission.service'
import { date, helper } from '@heyform-inc/utils'
import { clearFormAnalyticCache } from '@model'

import { FormAnalyticRepository } from '../repository/form/form-analytic.repository'

interface FormAnalyticOptions {
  formId: string
  startAt: Date
  endAt: Date
  isNext?: boolean
}

interface FormAnalyticResult {
  avgTotalVisits: number
  avgSubmissionCount: number
  avgAverageTime: number
}

@Injectable()
export class FormAnalyticService {
  constructor(
    private readonly repository: FormAnalyticRepository,
    private readonly submissionService: SubmissionService,
    private readonly redisService: RedisService
  ) {}

  public async summary({ formId, startAt, endAt, isNext }: FormAnalyticOptions) {
    const [avgTotalVisits, result] = await Promise.all([
      this.getAverageTotalVisits(formId, startAt, endAt),
      this.submissionService.analytic(
        formId,
        Math.floor(startAt.getTime() / 1000),
        Math.floor(endAt.getTime() / 1000)
      )
    ])

    const analytic = {
      avgTotalVisits: 0,
      avgSubmissionCount: 0,
      avgAverageTime: 0
    }

    if (avgTotalVisits > 0) {
      analytic.avgTotalVisits = avgTotalVisits

      if (helper.isValidArray(result)) {
        analytic.avgSubmissionCount = result[0].avgSubmissionCount
        analytic.avgAverageTime = result[0].avgAverageTime
      }

      return analytic
    } else if (isNext) {
      return analytic
    } else {
      return {} as FormAnalyticResult
    }
  }

  public async getAverageTotalVisits(formId: string, startAt: Date, endAt: Date): Promise<number> {
    return this.repository.averageVisits(formId, startAt, endAt)
  }
  async updateTotalVisits(formId: string) {
    const now = date()
    await this.repository.incrementVisits(
      formId,
      now.startOf('day').toDate(),
      now.endOf('day').toDate()
    )
    await clearFormAnalyticCache(this.redisService, formId)
  }
  delete(formId: string | string[]) {
    return this.repository.delete([formId].flat())
  }
}
