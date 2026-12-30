import { FieldKindEnum, SubmissionStatusEnum } from '@heyform-inc/shared-types-enums'
import { BadRequestException } from '@nestjs/common'
import assert from 'assert'

import { UpdateSubmissionAnswerResolver } from '../src/resolver/submission/update-submission-answer.resolver'
import { RestApiService } from '../src/rest-api/rest-api.service'

function createService(existingAnswer = true, status = SubmissionStatusEnum.PUBLIC) {
  const writes: Array<{ kind: 'create' | 'update'; answer: any }> = []
  const submissions = {
    async findByFormId() {
      return {
        answers: existingAnswer ? [{ id: 'url_1' }] : [],
        status
      }
    },
    async createAnswer(_submissionId: string, answer: any) {
      writes.push({ kind: 'create', answer })
      return true
    },
    async updateAnswer(_submissionId: string, answer: any) {
      writes.push({ kind: 'update', answer })
      return true
    }
  }

  const queued: string[] = []
  const reports = {
    addQueue: async (formId: string) => queued.push(formId)
  }
  const resolver = new UpdateSubmissionAnswerResolver(submissions as any, reports as any)
  return { resolver, submissions, reports, writes, queued }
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
    {
      id: 'signature_1',
      kind: FieldKindEnum.SIGNATURE,
      title: 'Signature'
    },
    {
      id: 'file_1',
      kind: FieldKindEnum.FILE_UPLOAD,
      title: 'Attachment'
    },
    {
      id: 'payment_1',
      kind: FieldKindEnum.PAYMENT,
      title: 'Payment'
    }
  ]
} as any

async function testRejectsUnsafeValueUsingServerFieldKind() {
  const { resolver, writes, queued } = createService()

  await assert.rejects(
    () =>
      resolver.updateSubmissionAnswer(form, {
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
  const { resolver, writes, queued } = createService(existingAnswer)

  const result = await resolver.updateSubmissionAnswer(form, {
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
      kind: existingAnswer ? 'update' : 'create',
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
  const { resolver, writes, queued } = createService(false)

  await assert.rejects(
    () =>
      resolver.updateSubmissionAnswer(form, {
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
      resolver.updateSubmissionAnswer(form, {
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
      resolver.updateSubmissionAnswer(form, {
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
      resolver.updateSubmissionAnswer(form, {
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

async function testRejectsNonRetainedSubmission() {
  const { resolver, writes, queued } = createService(true, SubmissionStatusEnum.PRIVATE)

  await assert.rejects(
    () =>
      resolver.updateSubmissionAnswer(form, {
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

async function testRestEditQueuesReport(existingAnswer: boolean) {
  const { submissions, reports, writes, queued } = createService(existingAnswer)
  const forms = {
    findById: async () => ({ ...form, id: 'form_1', teamId: 'team_1', projectId: 'project_1' })
  }
  const scopes = ['submissions:write']
  const principal = {
    scopes,
    workspaces: new Map([['team_1', { scopes, projectIds: new Set(['project_1']) }]])
  }
  const api = new RestApiService(
    null,
    null,
    null,
    null,
    forms as any,
    submissions as any,
    null,
    reports as any
  )
  const edit = (value: string) =>
    api.editSubmissionAnswer(principal as any, 'form_1', 'a'.repeat(24), {
      fieldId: 'url_1',
      value
    })

  await assert.rejects(() => edit('javascript:alert(document.domain)'), BadRequestException)
  assert.deepStrictEqual(queued, [])

  await edit('https://legit.example/path')
  assert.deepStrictEqual(
    writes.map(write => write.kind),
    [existingAnswer ? 'update' : 'create']
  )
  assert.deepStrictEqual(queued, ['form_1'])
}

async function run() {
  await testRejectsUnsafeValueUsingServerFieldKind()
  await testPersistsOnlyServerDerivedAnswerMetadata(true)
  await testPersistsOnlyServerDerivedAnswerMetadata(false)
  await testRejectsUnknownAndUnsafeSpecialFields()
  await testRejectsNonRetainedSubmission()
  await testRestEditQueuesReport(true)
  await testRestEditQueuesReport(false)
}

if (require.main === module) {
  run().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
}
