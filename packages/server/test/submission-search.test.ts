import {
  FieldKindEnum,
  SubmissionCategoryEnum,
  SubmissionStatusEnum
} from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import { RestApiService } from '../src/rest-api/rest-api.service'
import { FormReportService } from '../src/service/form-report.service'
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

function serviceWith(answers: any[][]) {
  const rows = answers.map((answers, index) => ({
    id: String(index),
    status: SubmissionStatusEnum.PUBLIC,
    answers
  }))
  const queries: any[] = []
  const repository = {
    findAll: async (options: any) => {
      queries.push(options)
      return rows.slice((options.page - 1) * options.limit, options.page * options.limit)
    },
    count: async () => rows.length
  }
  return { service: new SubmissionService(repository as any, null, null), queries }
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
  assert.deepStrictEqual([all.total, ids(all.submissions)], [3, ['0', '1', '2']])

  const inQuestion = await service.search({ formId: 'form' }, 'too', 'q2')
  assert.deepStrictEqual(ids(inQuestion.submissions), ['1', '2'])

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
    [13, ['0', '100', '200', '300', '400']]
  )
  assert.deepStrictEqual(
    queries.map(({ page, submittedFrom }) => [page, submittedFrom]),
    [
      [1, 5],
      [2, 5],
      [3, 5]
    ]
  )

  const last = await service.search({ ...options, page: 3 }, 'match')
  assert.deepStrictEqual([last.total, ids(last.submissions)], [13, ['1000', '1100', '1200']])
}

async function testFiltersAreCheckedAndPassedOn() {
  const { service, queries } = serviceWith([[text('hello')]])
  const forms = { findById: async () => ({ id: 'form', teamId: 'team', projectId: 'project' }) }
  const principal: any = {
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
        }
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
