import { Injectable } from '@nestjs/common'

import { RedisService } from './redis.service'
import { SubmissionService } from './submission.service'
import { date, helper, parseJson } from '@heyform-inc/utils'
import {
  FormAnalyticRangeEnum,
  clearFormAnalyticCache,
  formAnalyticCacheKey,
  getFormAnalyticCacheGeneration
} from '@model'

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

interface FormAnalyticChange {
  value: number
  change?: number
}

export interface FormAnalyticOverview {
  totalVisits: FormAnalyticChange
  submissionCount: FormAnalyticChange
  completeRate: FormAnalyticChange
  averageTime: FormAnalyticChange
}

function getChanges(prev: number, next: number, isInteger = true) {
  const result: FormAnalyticChange = {
    value: isInteger ? Math.ceil(next) : next
  }

  if (helper.isValid(prev)) {
    const p = prev || 1
    result.change = Math.round(((next - p) * 100) / p)
  }

  return result
}

function getRate(totalVisits: number, submissionCount: number) {
  if (helper.isNil(totalVisits) || helper.isNil(submissionCount)) {
    return
  }

  if (totalVisits > 0 && submissionCount > 0) {
    return Math.min(100, 100 * (submissionCount / totalVisits))
  } else if (totalVisits < 1 && submissionCount > 1) {
    return 100
  } else {
    return 0
  }
}

@Injectable()
export class FormAnalyticService {
  constructor(
    private readonly repository: FormAnalyticRepository,
    private readonly submissionService: SubmissionService,
    private readonly redisService: RedisService
  ) {}

  // The numbers on the Analytics page: the range ending today, and the change from the range before
  public async overview(
    formId: string,
    range: FormAnalyticRangeEnum
  ): Promise<FormAnalyticOverview> {
    // Read the generation before computing: if a visit or submission bumps it
    // meanwhile, this result is cached under the old generation and never read.
    const generation = await getFormAnalyticCacheGeneration(this.redisService, formId)
    const key = formAnalyticCacheKey(formId, range, generation)
    const cache = await this.redisService.get(key)

    if (helper.isValid(cache)) {
      return parseJson(cache)
    }

    const now = date().endOf('day')
    let startAt: Date
    let prevStartAt: Date

    switch (range) {
      case FormAnalyticRangeEnum.WEEK:
        startAt = now.subtract(7, 'days').startOf('day').toDate()
        prevStartAt = now.subtract(14, 'days').startOf('day').toDate()
        break

      case FormAnalyticRangeEnum.MONTH:
        startAt = now.subtract(1, 'months').startOf('day').toDate()
        prevStartAt = now.subtract(2, 'months').startOf('day').toDate()
        break

      case FormAnalyticRangeEnum.THREE_MONTH:
        startAt = now.subtract(3, 'months').startOf('day').toDate()
        prevStartAt = now.subtract(6, 'months').startOf('day').toDate()
        break

      case FormAnalyticRangeEnum.SIX_MONTH:
        startAt = now.subtract(6, 'months').startOf('day').toDate()
        prevStartAt = now.subtract(12, 'months').startOf('day').toDate()
        break

      case FormAnalyticRangeEnum.YEAR:
        startAt = now.subtract(1, 'years').startOf('day').toDate()
        prevStartAt = now.subtract(2, 'years').startOf('day').toDate()
        break
    }

    const [prev, next] = await Promise.all([
      this.summary({
        formId,
        startAt: prevStartAt,
        endAt: startAt
      }),
      this.summary({
        formId,
        startAt,
        endAt: now.toDate(),
        isNext: true
      })
    ])

    const prevRate = getRate(prev.avgTotalVisits, prev.avgSubmissionCount)
    const nextRate = getRate(next.avgTotalVisits, next.avgSubmissionCount)

    const result = {
      totalVisits: getChanges(prev.avgTotalVisits, next.avgTotalVisits),
      submissionCount: getChanges(prev.avgSubmissionCount, next.avgSubmissionCount),
      completeRate: {
        value: nextRate,
        change: prevRate ? nextRate - prevRate : undefined
      },
      averageTime: getChanges(prev.avgAverageTime, next.avgAverageTime, false)
    }

    await this.redisService.set({
      key,
      value: JSON.stringify(result),
      duration: '10m'
    })

    return result
  }

  public async summary({ formId, startAt, endAt, isNext }: FormAnalyticOptions) {
    const [avgTotalVisits, result] = await Promise.all([
      this.getTotalVisits(formId, startAt, endAt),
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

  public async getTotalVisits(formId: string, startAt: Date, endAt: Date): Promise<number> {
    return this.repository.countVisits(formId, startAt, endAt)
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
