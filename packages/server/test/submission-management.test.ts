import { SubmissionCategoryEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import { DeleteSubmissionResolver } from '../src/resolver/submission/delete-submission.resolver'
import { SubmissionAnswersResolver } from '../src/resolver/submission/submission-answers.resolver'
import { SubmissionsResolver } from '../src/resolver/submission/submissions.resolver'
import { UpdateSubmissionsCategoryResolver } from '../src/resolver/submission/update-submissions-category.resolver'
import { SubmissionService } from '../src/service/submission.service'

type Row = Record<string, any>

async function testManagementUsesScopedRepositoryOperations() {
  const calls: unknown[][] = []
  const record =
    (name: string, result: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args])
      return result
    }
  const service = new SubmissionService(
    {
      deleteByIds: record('delete', false),
      deleteAll: record('all', true),
      updateCategory: record('category', true),
      findAll: record('list', []),
      count: record('count', 0),
      countAllWithFieldId: record('countField', 0),
      findAllWithFieldId: record('field', [])
    } as any,
    {} as any,
    {} as any
  )
  const category = { formId: 'form', submissionIds: ['id'], category: SubmissionCategoryEnum.SPAM }
  const options = { formId: 'form', labelId: 'label', page: 2, limit: 10 }
  assert.equal(await service.deleteByIds('form', []), false)
  await service.deleteByIds('form')
  await service.deleteAll(['first', 'second'])
  assert.equal(await service.updateCategory(category), true)
  await service.findAll(options)
  await service.count(options)
  await service.countAllWithFieldId('form', 'field', true)
  await service.findAllWithFieldId('form', 'field', 2, 10, true)
  assert.deepEqual(calls, [
    ['delete', 'form', []],
    ['delete', 'form', undefined],
    ['all', ['first', 'second']],
    ['category', category],
    ['list', options],
    ['count', options],
    ['countField', 'form', 'field', true],
    ['field', 'form', 'field', 2, 10, true]
  ])
}
async function testInboxWithoutSubmissionsSkipsTheList() {
  let listed = 0
  const resolver = new SubmissionsResolver(
    {
      count: async () => 0,
      findAll: async () => {
        listed += 1
        return []
      }
    } as any,
    null
  )

  assert.deepStrictEqual(
    await resolver.submissions({} as any, { settings: {} } as any, { formId: 'form_1' }),
    { total: 0, submissions: [] }
  )
  assert.strictEqual(listed, 0)
}

async function testInboxPassesTheFiltersToBothTheTotalAndTheList() {
  const counted: Row[] = []
  const listed: Row[] = []
  const edit = { from: null, to: { id: 'q1' }, editedAt: 5, source: 'api' }
  const rows = [
    { id: 's1', edits: [] },
    {
      id: 's2',
      edits: [
        { ...edit, editedBy: 'u1' },
        { ...edit, editedBy: 'gone' },
        { ...edit, editedBy: 'u1' }
      ]
    }
  ]
  const resolver = new SubmissionsResolver(
    {
      count: async (options: Row) => {
        counted.push(options)
        return 41
      },
      findAll: async (options: Row) => {
        listed.push(options)
        return rows
      }
    } as any,
    {
      findAll: async (ids: string[]) => {
        assert.deepStrictEqual(ids, ['u1', 'gone'])
        return [{ id: 'u1', name: 'Ada' }]
      }
    } as any
  )

  const result = await resolver.submissions({} as any, { settings: {} } as any, {
    formId: 'form_1',
    category: SubmissionCategoryEnum.SPAM,
    labelId: 'label_1',
    page: 2,
    limit: 20
  })

  assert.strictEqual(result.total, 41)
  assert.deepStrictEqual(
    result.submissions.map(row => row.edits.map(({ editorName }) => editorName)),
    // The second account no longer exists.
    [[], ['Ada', undefined, 'Ada']]
  )
  assert.deepStrictEqual(counted, [
    { formId: 'form_1', category: SubmissionCategoryEnum.SPAM, labelId: 'label_1' }
  ])
  assert.deepStrictEqual(listed, [
    {
      formId: 'form_1',
      category: SubmissionCategoryEnum.SPAM,
      labelId: 'label_1',
      page: 2,
      limit: 20,
      withIp: false
    }
  ])
}

async function testAnswerListReturnsTheOneAnswerPerSubmission() {
  const queries: any[][] = []
  const resolver = new SubmissionAnswersResolver({
    countAllWithFieldId: async (...args: any[]) => {
      queries.push(args)
      return 2
    },
    findAllWithFieldId: async (...args: any[]) => {
      queries.push(args)
      return [
        { id: 's2', endAt: 200, answers: [{ id: 'field_1', kind: 'short_text', value: 'Ada' }] },
        { id: 's1', endAt: 100, answers: [{ id: 'field_1', kind: 'short_text', value: 'Bob' }] }
      ]
    }
  } as any)

  const result = await resolver.submissionAnswers({} as any, {
    formId: 'form_1',
    fieldId: 'field_1',
    page: 1,
    limit: 30,
    otherOnly: true
  })

  assert.deepStrictEqual(result, {
    total: 2,
    answers: [
      { submissionId: 's2', kind: 'short_text', value: 'Ada', endAt: 200 },
      { submissionId: 's1', kind: 'short_text', value: 'Bob', endAt: 100 }
    ]
  })
  assert.deepStrictEqual(queries, [
    ['form_1', 'field_1', true],
    ['form_1', 'field_1', 1, 30, true]
  ])

  const empty = new SubmissionAnswersResolver({
    countAllWithFieldId: async () => 0,
    findAllWithFieldId: async () => {
      throw new Error('nothing to list')
    }
  } as any)

  assert.deepStrictEqual(
    await empty.submissionAnswers({} as any, { formId: 'form_1', fieldId: 'field_1' }),
    { total: 0, answers: [] }
  )
}

// Both mutations act on the form the guard let the caller into, which is the one in the input
async function testInboxActionsActOnTheGuardedForm() {
  const calls: any[] = []
  const service = {
    deleteByIds: async (...args: any[]) => {
      calls.push(['delete', ...args])
      return true
    },
    updateCategory: async (options: Row) => {
      calls.push(['category', options])
      return true
    }
  }

  assert.strictEqual(
    await new DeleteSubmissionResolver(
      service as any,
      {
        addQueue: async (formId: string) => calls.push(['report', formId])
      } as any
    ).deleteSubmissions({
      formId: 'form_1',
      submissionIds: ['s1', 's2']
    }),
    true
  )
  assert.strictEqual(
    await new UpdateSubmissionsCategoryResolver(service as any).updateSubmissionsCategory({
      formId: 'form_1',
      submissionIds: ['s1'],
      category: SubmissionCategoryEnum.SPAM
    }),
    true
  )
  assert.deepStrictEqual(calls, [
    ['delete', 'form_1', ['s1', 's2']],
    ['report', 'form_1'],
    ['category', { formId: 'form_1', submissionIds: ['s1'], category: SubmissionCategoryEnum.SPAM }]
  ])
}

async function run() {
  await testManagementUsesScopedRepositoryOperations()
  await testInboxWithoutSubmissionsSkipsTheList()
  await testInboxPassesTheFiltersToBothTheTotalAndTheList()
  await testAnswerListReturnsTheOneAnswerPerSubmission()
  await testInboxActionsActOnTheGuardedForm()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
