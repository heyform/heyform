import { FieldKindEnum, SubmissionStatusEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import { FormReportResolver } from '../src/resolver/form/form-report.resolver'
import { FormReportService } from '../src/service/form-report.service'
import { FORM_REPORT_RATE } from '@environments'
import { OTHER_CHOICE_ID } from '@heyform-inc/answer-utils'
import { hs } from '@heyform-inc/utils'

import { MongoSubmissionRepository } from '../src/repository/submission/mongo-submission.repository'

const choices = [
  { id: 'motion', label: 'Motion' },
  { id: 'producer', label: 'Producer' }
]

async function generate(fields: any[], answers: any[][]) {
  let saved: any
  const service = new FormReportService(
    {
      findByForm: async () => null,
      create: async (data: any) => {
        saved = data
        return 'report'
      }
    } as any,
    { findById: async () => ({ fields }) } as any,
    {} as any,
    { findAllByForm: async () => answers.map(row => ({ answers: row })) } as any,
    {} as any
  )

  await service.generate('form')
  return Object.fromEntries(saved.responses.map((row: any) => [row.id, row.chooses]))
}

function answer(id: string, kind: FieldKindEnum, value: unknown) {
  return { id, kind, value }
}

async function testCountsOtherAnswersBesideOptions() {
  const role = {
    id: 'role',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    properties: { allowOther: true, allowBlankOther: true, choices }
  }
  const legacy = {
    id: 'legacy',
    kind: FieldKindEnum.PICTURE_CHOICE,
    properties: { choices }
  }
  const plain = { id: 'plain', kind: FieldKindEnum.MULTIPLE_CHOICE, properties: { choices } }
  const yesNo = {
    id: 'yes-no',
    kind: FieldKindEnum.YES_NO,
    properties: {
      choices: [
        { id: 'yes', label: 'Yes' },
        { id: 'no', label: 'No' }
      ]
    }
  }
  const chooses = await generate(
    [role, legacy, plain, yesNo],
    [
      [
        answer('role', role.kind, { value: ['motion'] }),
        answer('legacy', legacy.kind, { value: [], other: 'Old typed answer' }),
        answer('plain', plain.kind, { value: ['motion'] }),
        answer('yes-no', yesNo.kind, 'yes')
      ],
      [answer('role', role.kind, { value: [], other: 'Editor' })],
      // A blank "Other" counts, too.
      [answer('role', role.kind, { value: [], other: '' })]
    ]
  )

  assert.deepStrictEqual(chooses.role, [
    { id: 'motion', count: 1 },
    { id: 'producer', count: 0 },
    { id: OTHER_CHOICE_ID, count: 2 }
  ])
  // Other answers saved before "Other" was turned off still get a row.
  assert.deepStrictEqual(chooses.legacy, [
    { id: 'motion', count: 0 },
    { id: 'producer', count: 0 },
    { id: OTHER_CHOICE_ID, count: 1 }
  ])
  // Every choice question stores an Other count, so a report without one is from before they were counted.
  assert.deepStrictEqual(chooses.plain, [
    { id: 'motion', count: 1 },
    { id: 'producer', count: 0 },
    { id: OTHER_CHOICE_ID, count: 0 }
  ])
  assert.deepStrictEqual(chooses['yes-no'], [
    { id: 'yes', count: 1 },
    { id: 'no', count: 0 }
  ])
}

async function rebuildsReport(fields: any[], responses: any[]) {
  let queued = false
  const resolver = new FormReportResolver(
    {
      findById: async () => ({ responses }),
      addQueue: async () => {
        queued = true
      }
    } as any,
    {
      findAllGroupInFieldIds: async () => [],
      count: async () => 3,
      countEdited: async () => 1
    } as any
  )

  const report = await resolver.formReport({ fields } as any, { formId: 'form' } as any)
  assert.deepStrictEqual([report.total, report.edited], [3, 1])
  return queued
}

async function testRebuildsReportsSavedBeforeOtherWasCounted() {
  // "Other" has since been turned off, but answers given before that still need counting.
  const fields = [{ id: 'role', kind: FieldKindEnum.MULTIPLE_CHOICE, properties: { choices } }]
  const legacy = [{ id: 'role', chooses: [{ id: 'motion', count: 1 }] }]
  const current = [
    { id: 'role', chooses: [...legacy[0].chooses, { id: OTHER_CHOICE_ID, count: 0 }] }
  ]

  assert.strictEqual(await rebuildsReport(fields, legacy), true)
  assert.strictEqual(await rebuildsReport(fields, current), false)
}

async function testBurstQueuesOneDelayedRebuild() {
  let count = 0
  const jobs: any[] = []
  const service = new FormReportService(
    null,
    null,
    {
      incrementWithExpiry: async (key: string, ttl: string) => {
        assert.strictEqual(key, 'rate:FormReportQueue:form')
        assert.strictEqual(ttl, FORM_REPORT_RATE)
        return ++count
      }
    } as any,
    null,
    { add: async (...args: any[]) => jobs.push(args) } as any
  )

  await Promise.all(Array.from({ length: 5 }, () => service.addQueue('form')))
  assert.deepStrictEqual(jobs, [
    [{ formId: 'form' }],
    [{ formId: 'form' }, { delay: hs(FORM_REPORT_RATE) * 1000 }]
  ])
}

async function testLastDeletionClearsReport() {
  const updates: any[] = []
  const service = new FormReportService(
    {
      findByForm: async () => ({ id: 'report', responses: [{ id: 'role', count: 1 }] }),
      update: async (...args: any[]) => updates.push(args)
    } as any,
    { findById: async () => ({ fields: [{ id: 'role', kind: FieldKindEnum.SHORT_TEXT }] }) } as any,
    null,
    { findAllByForm: async () => [] } as any,
    null
  )

  await service.generate('form')
  assert.deepStrictEqual(updates, [['report', []]])
}

async function testMongoLimitsEachFieldBeforeUnwinding() {
  const fields: string[] = []
  const sample = { submissionId: 's1', kind: FieldKindEnum.SHORT_TEXT, value: 'yes', endAt: 3 }
  const repo = new MongoSubmissionRepository({
    aggregate: async (pipeline: any[]) => {
      const fieldId = pipeline[0].$match['answers.id']
      fields.push(fieldId)
      assert.deepStrictEqual(pipeline[0].$match, {
        formId: { $eq: 'form' },
        status: SubmissionStatusEnum.PUBLIC,
        'answers.id': fieldId
      })
      assert.deepStrictEqual(pipeline.slice(1, 6), [
        { $sort: { endAt: -1, _id: -1 } },
        { $limit: 2 },
        { $unwind: '$answers' },
        { $match: { 'answers.id': fieldId } },
        { $limit: 2 }
      ])
      return fieldId === 'empty' ? [] : [sample]
    }
  } as any)

  const groups = await repo.findAllGroupInFieldIds('form', ['rare', 'empty', 'rare'], 2)
  assert.deepStrictEqual(fields, ['rare', 'empty'])
  assert.deepStrictEqual(groups, [{ _id: 'rare', answers: [sample] }])
}

async function run() {
  await testMongoLimitsEachFieldBeforeUnwinding()
  await testBurstQueuesOneDelayedRebuild()
  await testLastDeletionClearsReport()
  await testCountsOtherAnswersBesideOptions()
  await testRebuildsReportsSavedBeforeOtherWasCounted()
}

run().catch(error => {
  console.error(error)
  process.exit(1)
})
