import assert from 'assert'

import {
  FORM_ANALYTIC_CACHE_CLEAR_TIMEOUT_MS,
  FormAnalyticRangeEnum,
  formAnalyticCacheKey,
  formAnalyticGenerationKey
} from '../src/model/form-analytic.model'
import { FormAnalyticService } from '../src/service/form-analytic.service'
import { SubmissionService } from '../src/service/submission.service'
import { date } from '@heyform-inc/utils'

// A Redis that keeps values in memory and understands the commands the cache uses.
function memoryRedis() {
  const values = new Map<string, string>()
  const expiresAt = new Map<string, number>()
  const commands: any[][] = []
  let now = 0

  function get(key: string) {
    if (now >= (expiresAt.get(key) ?? Infinity)) values.delete(key)
    return values.get(key) ?? null
  }

  return {
    values,
    commands,
    advanceTime: (seconds: number) => (now += seconds),
    get: async (key: string) => get(key),
    set: async ({ key, value }: { key: string; value: string }) => {
      values.set(key, value)
      expiresAt.set(key, now + 600)
      return 'OK'
    },
    multi: async (batch: any[][]) => {
      commands.push(...batch)
      for (const [command, key, value, , ttl] of batch) {
        if (command === 'set') {
          values.set(key, value)
          expiresAt.set(key, now + ttl)
        }
      }
      return batch.map(() => [null, 1])
    }
  }
}

const neverSettles = () => new Promise<never>(() => undefined)

function submissionService(redis: any) {
  const repository = { create: async () => 'submission_1' }
  return new SubmissionService(repository as any, {} as any, redis)
}

function visitService(redis: any) {
  const model = { incrementVisits: async () => {} }
  return new FormAnalyticService(model as any, {} as any, redis)
}

function analyticService(redis: any, summary: FormAnalyticService['summary']) {
  return Object.assign(new FormAnalyticService({} as any, {} as any, redis), { summary })
}

async function assertSettlesWithinBound(promise: Promise<unknown>) {
  const startedAt = Date.now()
  let bound: NodeJS.Timeout | undefined

  const result = await Promise.race([
    promise,
    new Promise((_, reject) => {
      bound = setTimeout(
        () => reject(new Error('still waiting on Redis')),
        FORM_ANALYTIC_CACHE_CLEAR_TIMEOUT_MS * 4
      )
    })
  ]).finally(() => clearTimeout(bound))

  assert.ok(Date.now() - startedAt >= FORM_ANALYTIC_CACHE_CLEAR_TIMEOUT_MS - 50)
  return result
}

function testKeyFormat() {
  assert.strictEqual(
    formAnalyticCacheKey('form_1', FormAnalyticRangeEnum.WEEK, '3'),
    'form:form_1:analytic:7d:3'
  )
  assert.strictEqual(formAnalyticGenerationKey('form_1'), 'form:form_1:analytic:generation')
}

async function testVisitBumpsTheGeneration() {
  const redis = memoryRedis()

  await visitService(redis).updateTotalVisits('form_1')

  const generation = await redis.get(formAnalyticGenerationKey('form_1'))
  assert.ok(generation)
  await visitService(redis).updateTotalVisits('form_1')
  assert.notStrictEqual(await redis.get(formAnalyticGenerationKey('form_1')), generation)
}

async function testSubmissionBumpsTheGeneration() {
  const redis = memoryRedis()

  assert.strictEqual(
    await submissionService(redis).create({ formId: 'form_1', title: 'Test' }),
    'submission_1'
  )
  assert.ok(await redis.get(formAnalyticGenerationKey('form_1')))
}

async function testExpiredGenerationDoesNotReuseLiveCachedResults() {
  const redis = memoryRedis()
  let submissions = 1
  const service = analyticService(redis, async () => ({
    avgTotalVisits: 1,
    avgSubmissionCount: submissions,
    avgAverageTime: 0
  }))
  const input = { formId: 'form_1', range: FormAnalyticRangeEnum.WEEK }
  await submissionService(redis).create({ formId: input.formId, title: 'Test' })
  const generation = await redis.get(formAnalyticGenerationKey(input.formId))

  // A dashboard query just before generation expiry creates a still-live cache entry.
  redis.advanceTime(24 * 60 * 60 - 60)
  assert.strictEqual((await service.overview(input.formId, input.range)).submissionCount.value, 1)
  redis.advanceTime(61)
  assert.strictEqual(await redis.get(formAnalyticGenerationKey(input.formId)), null)
  assert.ok(await redis.get(formAnalyticCacheKey(input.formId, input.range, generation!)))

  submissions = 2
  await submissionService(redis).create({ formId: input.formId, title: 'Test' })
  assert.strictEqual((await service.overview(input.formId, input.range)).submissionCount.value, 2)
}

async function testRedisErrorDoesNotFailTheSubmission() {
  const redis = {
    multi: async () => {
      throw new Error('redis down')
    }
  }

  assert.strictEqual(
    await submissionService(redis).create({ formId: 'form_1', title: 'Test' }),
    'submission_1'
  )
}

async function testUnresponsiveRedisDoesNotHoldTheSubmission() {
  const redis = { multi: neverSettles }

  const id = await assertSettlesWithinBound(
    submissionService(redis).create({ formId: 'form_1', title: 'Test' })
  )

  assert.strictEqual(id, 'submission_1')
}

async function testUnresponsiveRedisDoesNotHoldTheVisit() {
  const redis = { multi: neverSettles }

  await assertSettlesWithinBound(visitService(redis).updateTotalVisits('form_1'))
}

// A query reads the old numbers, a submission lands and invalidates, then the
// query finishes and writes its old result. The next query must not serve it.
async function testLateWriteFromAnInFlightQueryIsNeverServed() {
  const redis = memoryRedis()
  const stored = { submissions: 0 }
  let releaseFirstQuery: () => void = () => undefined
  const firstQueryHeld = new Promise<void>(resolve => (releaseFirstQuery = resolve))
  let calls = 0

  const analytics = {
    summary: async () => {
      const submissions = stored.submissions
      // The first query's two summaries read the old numbers, then wait.
      if (calls++ < 2) {
        await firstQueryHeld
      }
      return { avgTotalVisits: 1, avgSubmissionCount: submissions, avgAverageTime: 0 }
    }
  }
  const service = analyticService(redis, analytics.summary)
  const input = { formId: 'form_1', range: FormAnalyticRangeEnum.WEEK }

  const firstQuery = service.overview(input.formId, input.range)
  await new Promise(resolve => setImmediate(resolve))

  stored.submissions = 1
  await submissionService(redis).create({ formId: 'form_1', title: 'Test' })

  releaseFirstQuery()
  assert.strictEqual((await firstQuery).submissionCount.value, 0)

  const nextQuery = await service.overview(input.formId, input.range)
  assert.strictEqual(nextQuery.submissionCount.value, 1)
}

async function testOverviewKeepsSubmissionsWithoutVisits() {
  const rows = [[], [{ avgSubmissionCount: 2, avgAverageTime: 3.5 }]]
  const service = new FormAnalyticService(
    { countVisits: async () => 0 } as any,
    { analytic: async () => rows.shift() } as any,
    memoryRedis() as any
  )
  assert.deepStrictEqual(await service.overview('form_1', FormAnalyticRangeEnum.WEEK), {
    totalVisits: { value: 0, change: 0 },
    submissionCount: { value: 2 },
    completeRate: { value: 0, change: 0 },
    averageTime: { value: 3.5 }
  })
}

async function testChangesUsePercentAndPercentagePoints() {
  const rows = [
    { avgTotalVisits: 10, avgSubmissionCount: 2, avgAverageTime: 4 },
    { avgTotalVisits: 20, avgSubmissionCount: 8, avgAverageTime: 2 }
  ]
  const service = analyticService(memoryRedis(), async () => rows.shift())
  assert.deepStrictEqual(await service.overview('form_1', FormAnalyticRangeEnum.WEEK), {
    totalVisits: { value: 20, change: 100 },
    submissionCount: { value: 8, change: 300 },
    completeRate: { value: 40, change: 20 },
    averageTime: { value: 2, change: -50 }
  })
}

async function testAdjacentCalendarRanges() {
  for (const [range, length, unit] of [
    [FormAnalyticRangeEnum.WEEK, 7, 'day'],
    [FormAnalyticRangeEnum.MONTH, 1, 'month'],
    [FormAnalyticRangeEnum.THREE_MONTH, 3, 'month'],
    [FormAnalyticRangeEnum.SIX_MONTH, 6, 'month'],
    [FormAnalyticRangeEnum.YEAR, 1, 'year']
  ] as const) {
    const periods: Date[][] = []
    const seconds: number[][] = []
    const service = new FormAnalyticService(
      {
        countVisits: async (_id: string, start: Date, end: Date) => {
          periods.push([start, end])
          return 0
        }
      } as any,
      {
        analytic: async (_id: string, start: number, end: number) => {
          seconds.push([start, end])
          return []
        }
      } as any,
      memoryRedis() as any
    )
    await service.overview('form_1', range)
    const [[prevStart, prevEnd], [start, end]] = periods
    assert.strictEqual(prevEnd.getTime() + 1, start.getTime())
    assert.strictEqual(seconds[0][1] + 1, seconds[1][0])
    assert.deepStrictEqual(end, date().endOf('day').toDate())
    assert.deepStrictEqual(
      start,
      date(end).subtract(length, unit).add(1, 'day').startOf('day').toDate()
    )
    assert.deepStrictEqual(
      prevStart,
      date(end)
        .subtract(length * 2, unit)
        .add(1, 'day')
        .startOf('day')
        .toDate()
    )
  }
}

async function run() {
  await testOverviewKeepsSubmissionsWithoutVisits()
  await testChangesUsePercentAndPercentagePoints()
  await testAdjacentCalendarRanges()
  testKeyFormat()
  await testVisitBumpsTheGeneration()
  await testSubmissionBumpsTheGeneration()
  await testExpiredGenerationDoesNotReuseLiveCachedResults()
  await testRedisErrorDoesNotFailTheSubmission()
  await testUnresponsiveRedisDoesNotHoldTheSubmission()
  await testUnresponsiveRedisDoesNotHoldTheVisit()
  await testLateWriteFromAnInFlightQueryIsNeverServed()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
