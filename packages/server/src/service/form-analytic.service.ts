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

const ANALYTIC_RANGES = {
  [FormAnalyticRangeEnum.WEEK]: [7, 'day'],
  [FormAnalyticRangeEnum.MONTH]: [1, 'month'],
  [FormAnalyticRangeEnum.THREE_MONTH]: [3, 'month'],
  [FormAnalyticRangeEnum.SIX_MONTH]: [6, 'month'],
  [FormAnalyticRangeEnum.YEAR]: [1, 'year']
} as const

interface FormAnalyticOptions {
  formId: string
  startAt: Date
  endAt: Date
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

  if (prev > 0) {
    result.change = Math.round(((next - prev) * 100) / prev)
  } else if (prev === 0 && next === 0) {
    result.change = 0
  }

  return result
}

function getRate(totalVisits: number, submissionCount: number) {
  return totalVisits > 0 ? Math.min(100, 100 * (submissionCount / totalVisits)) : 0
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

    const end = date().endOf('day')
    const [length, unit] = ANALYTIC_RANGES[range]
    // Both repository bounds are inclusive. Start the day after the previous period ends.
    const prevEnd = end.subtract(length, unit)
    const start = prevEnd.add(1, 'day').startOf('day')
    const prevStart = end
      .subtract(2 * length, unit)
      .add(1, 'day')
      .startOf('day')

    const [prev, next] = await Promise.all([
      this.summary({ formId, startAt: prevStart.toDate(), endAt: prevEnd.toDate() }),
      this.summary({ formId, startAt: start.toDate(), endAt: end.toDate() })
    ])

    const prevRate = getRate(prev.avgTotalVisits, prev.avgSubmissionCount)
    const nextRate = getRate(next.avgTotalVisits, next.avgSubmissionCount)

    const result = {
      totalVisits: getChanges(prev.avgTotalVisits, next.avgTotalVisits),
      submissionCount: getChanges(prev.avgSubmissionCount, next.avgSubmissionCount),
      completeRate: {
        value: nextRate,
        change: prevRate || nextRate === 0 ? nextRate - prevRate : undefined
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

  public async summary({ formId, startAt, endAt }: FormAnalyticOptions) {
    const [avgTotalVisits, result] = await Promise.all([
      this.getTotalVisits(formId, startAt, endAt),
      this.submissionService.analytic(
        formId,
        Math.floor(startAt.getTime() / 1000),
        Math.floor(endAt.getTime() / 1000)
      )
    ])

    return {
      avgTotalVisits,
      avgSubmissionCount: result[0]?.avgSubmissionCount ?? 0,
      avgAverageTime: result[0]?.avgAverageTime ?? 0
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
