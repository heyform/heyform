import {
  FieldKindEnum,
  SubmissionCategoryEnum,
  SubmissionStatusEnum
} from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import { RestApiService } from '../src/rest-api/rest-api.service'
import { FormReportService } from '../src/service/form-report.service'
import { RedisService } from '../src/service/redis.service'
import { SubmissionService } from '../src/service/submission.service'

const choices = [
  { id: 'c1', label: 'Too expensive' },
  { id: 'c2', label: 'Hard to use' }
]

function text(value: string, id = 'q1') {
  return { id, kind: FieldKindEnum.SHORT_TEXT, title: 'Why?', value }
}

function choice(value: string[], other?: string) {
  return {
    id: 'q2',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title: 'Reason',
    properties: { choices },
    value: { value, other }
  }
}

function serviceWith(answers: any[][], redis?: RedisService) {
  const rows = answers.map((values, index) => ({
    id: String(answers.length - index),
    status: SubmissionStatusEnum.PUBLIC,
    answers: values
  }))
  const queries: any[] = []
  const repository = {
    findAll: async (options: any) => {
      queries.push(options)
      const { beforeId, page = 1, limit } = options
      const remaining = beforeId ? rows.filter(row => Number(row.id) < Number(beforeId)) : rows
      return remaining.slice((page - 1) * limit, page * limit)
    },
    count: async () => rows.length
  }
  return { service: new SubmissionService(repository as any, null, redis), queries, rows }
}

const ids = (rows: { id: string }[]) => rows.map(row => row.id)

async function testSearchReadsAnswersAsPeopleSeeThem() {
  const { service } = serviceWith([
    [text('The price is TOO high')],
    [choice(['c1'])],
    [choice([], 'Too slow')],
    [text('Fine'), choice(['c2'])],
    // A malformed old answer is skipped, not fatal
    [{ id: 'q3', kind: FieldKindEnum.ADDRESS, value: 'broken' }]
  ])

  const all = await service.search({ formId: 'form' }, 'too')
  assert.deepStrictEqual([all.total, ids(all.submissions)], [3, ['5', '4', '3']])

  const inQuestion = await service.search({ formId: 'form' }, 'too', 'q2')
  assert.deepStrictEqual(ids(inQuestion.submissions), ['4', '3'])

  // The stored ID isn't something a respondent wrote
  assert.strictEqual((await service.search({ formId: 'form' }, 'c1')).total, 0)
}

async function testSearchPagesOverMatchesAcrossBatches() {
  const { service, queries } = serviceWith(
    Array.from({ length: 1203 }, (_, index) => [text(index % 100 ? 'no' : 'match')])
  )
  const options = { formId: 'form', submittedFrom: 5, limit: 5 }

  const first = await service.search({ ...options, page: 1 }, 'match')
  assert.deepStrictEqual(
    [first.total, ids(first.submissions)],
    [13, ['1203', '1103', '1003', '903', '803']]
  )
  assert.deepStrictEqual(
    queries.map(({ beforeId, submittedFrom }) => [beforeId, submittedFrom]),
    [
      [undefined, 5],
      ['704', 5],
      ['204', 5]
    ]
  )

  const last = await service.search({ ...options, page: 3 }, 'match')
  assert.deepStrictEqual([last.total, ids(last.submissions)], [13, ['203', '103', '3']])
}

async function testSearchIgnoresNewerSubmissionsBetweenBatches() {
  const { service, rows } = serviceWith(Array.from({ length: 501 }, () => [text('match')]))
  const findAll = service.findAll.bind(service)
  service.findAll = async options => {
    const batch = await findAll(options)
    if (!options.beforeId) rows.unshift({ ...rows[0], id: '502' })
    return batch
  }
  const result = await service.search({ formId: 'form', page: 6, limit: 100 }, 'match')
  assert.deepStrictEqual([result.total, ids(result.submissions)], [501, ['1']])
}

async function testFindAllByFormReadsSequentialBatches() {
  const { service, queries, rows } = serviceWith(Array.from({ length: 2000 }, () => []))
  const findAll = service.findAll.bind(service)
  let reading = false
  service.findAll = async options => {
    assert.ok(!reading)
    reading = true
    const batch = await findAll(options)
    reading = false
    return batch
  }
  assert.deepStrictEqual(ids(await service.findAllByForm('form', true)), ids(rows))
  assert.deepStrictEqual(
    queries.map(({ beforeId, limit, withIp }) => [beforeId, limit, withIp]),
    [
      [undefined, 1000, true],
      ['1001', 1000, true],
      ['1', 1000, true]
    ]
  )
}

async function testFiltersAreCheckedAndPassedOn() {
  const counts = new Map<string, number>()
  const redis = new RedisService({
    eval: async (_script, _keys, key, ttl) => {
      assert.strictEqual(ttl, 60)
      const count = (counts.get(key) ?? 0) + 1
      counts.set(key, count)
      return [count, ttl]
    }
  } as any)
  const { service, queries } = serviceWith([[text('hello')]], redis)
  const forms = { findById: async () => ({ id: 'form', teamId: 'team', projectId: 'project' }) }
  const principal: any = {
    apiKeyId: 'key1',
    userId: 'user',
    scopes: ['submissions:read'],
    workspaces: new Map([
      ['team', { scopes: ['submissions:read'], projectIds: new Set(['project']) }]
    ])
  }
  const api = new RestApiService(null, null, null, null, forms as any, service, null, null)
  const list = (filters?: any, as = principal) => api.listSubmissions(as, 'form', 1, 30, filters)

  await list({ category: 'spam', startDate: '2026-12-01', endDate: '2026-12-31' })
  assert.deepStrictEqual(queries.pop(), {
    formId: 'form',
    page: 1,
    limit: 30,
    withIp: false,
    category: SubmissionCategoryEnum.SPAM,
    submittedFrom: Date.UTC(2026, 11, 1) / 1000,
    submittedBefore: Date.UTC(2027, 0, 1) / 1000
  })
  assert.strictEqual((await list({ query: ' HELLO ' })).total, 1)
  assert.strictEqual((await list({ query: 'bye' })).total, 0)
  assert.strictEqual((await list({ startDate: '2026-12-01', endDate: '2026-12-01' })).total, 1)

  for (const filters of [
    { query: ' ' },
    { query: 'x'.repeat(201) },
    { query: ['a', 'b'] },
    { fieldId: 'q1' },
    { category: 'nope' },
    { startDate: '2026-02-30' },
    { startDate: '2026-12-01T10:00:00Z' },
    { endDate: 'yesterday' },
    { startDate: '2026-12-02', endDate: '2026-12-01' }
  ])
    await assert.rejects(list(filters), { status: 400 }, JSON.stringify(filters))

  const denied = { ...principal, scopes: ['forms:read'] }
  await assert.rejects(list({ query: 'hello' }, denied), { status: 403 })
  assert.deepStrictEqual([...counts], [['submission-search:key1', 2]])
  counts.set('submission-search:key1', 29)
  await list({ query: 'hello' })
  const reads = queries.length
  await assert.rejects(list({ query: 'bye' }), { status: 429 })
  assert.strictEqual(queries.length, reads)
  await list()
  await list({ query: 'hello' }, { ...principal, apiKeyId: 'key2' })
  assert.strictEqual(counts.get('submission-search:key2'), 1)
  await assert.rejects(api.getFormAnalytics(denied, 'form', '7d'), { status: 403 })
  await assert.rejects(api.getFormReport(denied, 'form'), { status: 403 })
  await assert.rejects(api.getFormAnalytics(principal, 'form', '2w'), { status: 400 })
}

async function testReportNamesItsQuestionsAndChoices() {
  const stored = {
    responses: [
      {
        id: 'q2',
        total: 4,
        count: 3,
        average: 0,
        chooses: [
          { id: 'c1', count: 2 },
          { id: '__other__', count: 1 }
        ]
      },
      { id: 'q4', total: 4, count: 2, average: 4.5, chooses: [null, null, null, null, 1, 1] },
      { id: 'removed', total: 4, count: 4 }
    ]
  }
  const service = (report: unknown, total: number) =>
    new FormReportService(
      { findByForm: async () => report } as any,
      null,
      null,
      {
        count: async (options: unknown) => {
          assert.deepStrictEqual(options, { formId: 'form' })
          return total
        },
        countEdited: async () => 2
      } as any,
      null
    )
  const form: any = {
    id: 'form',
    fields: [
      { id: 'hello', kind: FieldKindEnum.WELCOME, title: ['Hi'] },
      {
        id: 'group',
        kind: FieldKindEnum.GROUP,
        properties: {
          fields: [
            {
              id: 'q2',
              kind: FieldKindEnum.MULTIPLE_CHOICE,
              title: ['Main ', ['b', ['reason']]],
              properties: { choices }
            }
          ]
        }
      },
      { id: 'q4', kind: FieldKindEnum.RATING, title: ['Rate us'] },
      { id: 'q1', kind: FieldKindEnum.LONG_TEXT, title: ['Why?'] }
    ]
  }

  assert.deepStrictEqual(await service(stored, 4).describe(form), {
    total: 4,
    edited: 2,
    questions: [
      {
        id: 'q2',
        kind: 'multiple_choice',
        title: 'Main reason',
        answered: 3,
        choices: [
          { id: 'c1', label: 'Too expensive', count: 2 },
          { id: 'c2', label: 'Hard to use', count: 0 },
          { id: '__other__', label: 'Other', count: 1 }
        ]
      },
      {
        id: 'q4',
        kind: 'rating',
        title: 'Rate us',
        answered: 2,
        average: 4.5,
        scores: [
          { score: 4, count: 1 },
          { score: 5, count: 1 }
        ]
      },
      { id: 'q1', kind: 'long_text', title: 'Why?', answered: 0 }
    ]
  })

  const skipped = await service({ responses: [] }, 3).describe(form)
  assert.strictEqual(skipped.total, 3)
  assert.ok(skipped.questions.every(question => question.answered === 0))

  const empty = await service(null, 0).describe(form)
  assert.strictEqual(empty.total, 0)
  assert.deepStrictEqual(
    empty.questions.map(question => question.answered),
    [0, 0, 0]
  )
}

async function run() {
  await testSearchReadsAnswersAsPeopleSeeThem()
  await testSearchPagesOverMatchesAcrossBatches()
  await testSearchIgnoresNewerSubmissionsBetweenBatches()
  await testFindAllByFormReadsSequentialBatches()
  await testFiltersAreCheckedAndPassedOn()
  await testReportNamesItsQuestionsAndChoices()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
