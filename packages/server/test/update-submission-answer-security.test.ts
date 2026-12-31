import { FieldKindEnum, SubmissionStatusEnum } from '@heyform-inc/shared-types-enums'
import { BadRequestException } from '@nestjs/common'
import assert from 'assert'

import { UpdateSubmissionAnswerResolver } from '../src/resolver/submission/update-submission-answer.resolver'
import { RestApiService } from '../src/rest-api/rest-api.service'
import { SubmissionService } from '../src/service/submission.service'
import { fieldValuesToAnswers } from '@heyform-inc/answer-utils'

const protectedAnswers = [
  { id: 'signature_1', kind: FieldKindEnum.SIGNATURE, title: 'Signature', value: 'signature.png' },
  {
    id: 'file_1',
    kind: FieldKindEnum.FILE_UPLOAD,
    title: 'Attachment',
    value: { filename: 'a.pdf' }
  },
  {
    id: 'payment_1',
    kind: FieldKindEnum.PAYMENT,
    title: 'Payment',
    value: { amount: 50, currency: 'usd' }
  }
]

function createService(existingAnswer = true, status = SubmissionStatusEnum.PUBLIC) {
  const writes: any[] = []
  const submissions = new SubmissionService(
    {
      async findByFormId(formId: string, id: string) {
        return {
          id,
          formId,
          answers: existingAnswer
            ? [{ id: 'url_1', value: 'https://old.example' }, ...protectedAnswers]
            : [],
          status
        }
      },
      async editAnswer(submissionId: string, answer: any, { editedAt, ...editor }: any) {
        assert.ok(Math.abs(editedAt - Date.now() / 1000) < 60)
        writes.push({ submissionId, answer, ...editor })
        return true
      }
    } as any,
    null,
    null
  )

  const queued: string[] = []
  const reports = {
    addQueue: async (formId: string) => queued.push(formId)
  }
  const resolver = new UpdateSubmissionAnswerResolver(submissions, reports as any)
  const edit = (input: any) => resolver.updateSubmissionAnswer({ id: 'user_1' } as any, form, input)
  return { edit, submissions, reports, writes, queued }
}

const form = {
  fields: [
    {
      id: 'url_1',
      kind: FieldKindEnum.URL,
      properties: { sourceUrl: 'https://example.com' },
      title: 'Website',
      validations: { required: true }
    },
    ...protectedAnswers.map(({ id, kind, title }) => ({ id, kind, title }))
  ]
} as any

async function testRejectsUnsafeValueUsingServerFieldKind() {
  const { edit, writes, queued } = createService()

  await assert.rejects(
    () =>
      edit({
        answer: {
          id: 'url_1',
          kind: FieldKindEnum.SHORT_TEXT,
          properties: {},
          value: 'javascript:alert(document.domain)'
        },
        formId: 'form_1',
        submissionId: 'submission_1'
      }),
    (error: unknown) =>
      error instanceof BadRequestException &&
      JSON.stringify(error.getResponse()).includes('Please enter a valid url')
  )
  assert.deepStrictEqual(writes, [])
  assert.deepStrictEqual(queued, [])
}

async function testPersistsOnlyServerDerivedAnswerMetadata(existingAnswer: boolean) {
  const { edit, writes, queued } = createService(existingAnswer)

  const result = await edit({
    answer: {
      id: 'url_1',
      kind: FieldKindEnum.SHORT_TEXT,
      properties: { sourceUrl: 'https://attacker.example' },
      value: 'https://legit.example/path'
    },
    formId: 'form_1',
    submissionId: 'submission_1'
  })

  assert.strictEqual(result, true)
  assert.deepStrictEqual(queued, ['form_1'])
  assert.deepStrictEqual(writes, [
    {
      submissionId: 'submission_1',
      editedBy: 'user_1',
      source: 'dashboard',
      answer: {
        id: 'url_1',
        kind: FieldKindEnum.URL,
        properties: { sourceUrl: 'https://example.com' },
        title: 'Website',
        value: 'https://legit.example/path'
      }
    }
  ])
}

async function testRejectsUnknownAndUnsafeSpecialFields() {
  const { edit, writes, queued } = createService(false)

  await assert.rejects(
    () =>
      edit({
        answer: {
          id: 'missing',
          value: 'https://example.com'
        },
        formId: 'form_1',
        submissionId: 'submission_1'
      }),
    /field does not exist/
  )
  await assert.rejects(
    () =>
      edit({
        answer: {
          id: 'signature_1',
          value: 'https://attacker.example/tracker.gif'
        },
        formId: 'form_1',
        submissionId: 'submission_1'
      }),
    /Invalid field value/
  )
  await assert.rejects(
    () =>
      edit({
        answer: {
          id: 'file_1',
          value: {
            filename: 'Signed_Contract.pdf',
            url: 'https://attacker.example/phish'
          }
        },
        formId: 'form_1',
        submissionId: 'submission_1'
      }),
    /Invalid field value/
  )
  await assert.rejects(
    () =>
      edit({
        answer: {
          id: 'payment_1',
          value: {
            amount: 100,
            currency: 'usd',
            paymentIntentId: 'pi_fake',
            receiptUrl: 'javascript:alert(document.domain)'
          }
        },
        formId: 'form_1',
        submissionId: 'submission_1'
      }),
    /Invalid field value/
  )
  assert.deepStrictEqual(writes, [])
  assert.deepStrictEqual(queued, [])
}

async function testRejectsClearingProtectedAnswers() {
  const { edit, writes } = createService()
  for (const { id } of protectedAnswers) {
    await assert.rejects(
      edit({ formId: 'form_1', submissionId: 'submission_1', answer: { id, value: null } }),
      BadRequestException
    )
  }
  assert.deepStrictEqual(writes, [])
}

async function testProtectsStoredAnswersAfterFieldKindChanges() {
  const { submissions, writes } = createService()
  const row = { id: 'submission_1', formId: 'form_1', answers: protectedAnswers }
  for (const { id, title } of protectedAnswers) {
    const answer = { id, title, kind: FieldKindEnum.SHORT_TEXT, value: 'new' }
    await assert.rejects(submissions.editAnswer(row, answer, 'user_1', 'api'), BadRequestException)
  }
  assert.deepStrictEqual(writes, [])
}

async function testSkippedAnswersDoNotCreateHistory() {
  const { submissions, writes } = createService()
  const answers = fieldValuesToAnswers(
    [
      { id: 'text', kind: FieldKindEnum.SHORT_TEXT },
      { id: 'choice', kind: FieldKindEnum.MULTIPLE_CHOICE },
      { id: 'matrix', kind: FieldKindEnum.CHOICE_MATRIX },
      { id: 'number', kind: FieldKindEnum.NUMBER },
      { id: 'terms', kind: FieldKindEnum.LEGAL_TERMS },
      {
        id: 'other',
        kind: FieldKindEnum.PICTURE_CHOICE,
        properties: { allowOther: true, allowBlankOther: true }
      }
    ],
    { number: 0, terms: false, other: { value: [], other: '' } }
  )
  const row = { id: 'submission_1', formId: 'form_1', answers }
  for (const answer of answers) {
    assert.strictEqual(
      await submissions.editAnswer(row, { ...answer, value: null }, 'user_1', 'dashboard'),
      true
    )
  }
  assert.deepStrictEqual(
    writes.map(write => write.answer.id),
    ['number', 'terms', 'other']
  )
}

async function testRejectsNonRetainedSubmission() {
  const { edit, writes, queued } = createService(true, SubmissionStatusEnum.PRIVATE)

  await assert.rejects(
    () =>
      edit({
        answer: {
          id: 'url_1',
          value: 'https://legit.example/path'
        },
        formId: 'form_1',
        submissionId: 'submission_1'
      }),
    /submission dose not exist/
  )
  assert.deepStrictEqual(writes, [])
  assert.deepStrictEqual(queued, [])
}

async function testLeavesAnUnchangedAnswerAlone() {
  const { edit, writes } = createService()
  const input = { formId: 'form_1', submissionId: 'submission_1' }

  assert.strictEqual(
    await edit({ ...input, answer: { id: 'url_1', value: 'https://old.example' } }),
    true
  )
  assert.deepStrictEqual(writes, [])
  await assert.rejects(() => edit({ ...input, answer: { id: 'url_1' } }), /value is missing/)
}

async function testRestEditRecordsItsSourceAndQueuesReport(apiKeyId: string, source: string) {
  const { submissions, reports, writes, queued } = createService(false)
  const forms = {
    findById: async () => ({ ...form, id: 'form_1', teamId: 'team_1', projectId: 'project_1' })
  }
  const scopes = ['submissions:write']
  const principal = {
    apiKeyId,
    userId: 'user_2',
    scopes,
    workspaces: new Map([['team_1', { scopes, projectIds: new Set(['project_1']) }]])
  }
  const api = new RestApiService(
    null,
    null,
    null,
    null,
    forms as any,
    submissions,
    null,
    reports as any
  )
  const edit = (value: string) =>
    api.editSubmissionAnswer(principal as any, 'form_1', 'a'.repeat(24), {
      fieldId: 'url_1',
      value
    })

  await assert.rejects(() => edit('javascript:alert(document.domain)'), BadRequestException)
  await assert.rejects(
    api.editSubmissionAnswer(principal as any, 'form_1', 'a'.repeat(24), {
      fieldId: 'payment_1',
      value: { amount: 100, currency: 'usd', paymentIntentId: 'pi_fake' }
    }),
    BadRequestException
  )
  assert.deepStrictEqual(queued, [])

  await edit('https://legit.example/path')
  assert.deepStrictEqual(
    writes.map(({ editedBy, source, answer }) => [editedBy, source, answer.value]),
    [['user_2', source, 'https://legit.example/path']]
  )
  assert.deepStrictEqual(queued, ['form_1'])
}

async function run() {
  await testRejectsUnsafeValueUsingServerFieldKind()
  await testPersistsOnlyServerDerivedAnswerMetadata(true)
  await testPersistsOnlyServerDerivedAnswerMetadata(false)
  await testRejectsUnknownAndUnsafeSpecialFields()
  await testRejectsClearingProtectedAnswers()
  await testProtectsStoredAnswersAfterFieldKindChanges()
  await testSkippedAnswersDoNotCreateHistory()
  await testRejectsNonRetainedSubmission()
  await testLeavesAnUnchangedAnswerAlone()
  await testRestEditRecordsItsSourceAndQueuesReport('key_1', 'api')
  await testRestEditRecordsItsSourceAndQueuesReport('session:user_2', 'agent')
}

if (require.main === module) {
  run().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
}
