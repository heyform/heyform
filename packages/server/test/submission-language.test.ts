import assert from 'assert'

process.env.FORM_ENCRYPTION_KEY ||= 'test-form-encryption-key'

/* eslint-disable @typescript-eslint/no-var-requires */
const { CaptchaKindEnum, FieldKindEnum } = require('@heyform-inc/shared-types-enums')
const {
  CompleteSubmissionResolver
} = require('../src/resolver/endpoint/complete-submission.resolver')
const { ExportFileService } = require('../src/service/export-file.service')
const { getSubmissionLanguage, hasFormTranslations } = require('../src/utils/translation')
const { webhookPayload } = require('../src/apps/webhook')
const { RestApiService } = require('../src/rest-api/rest-api.service')
const { SubmissionStatusEnum } = require('@heyform-inc/shared-types-enums')
/* eslint-enable @typescript-eslint/no-var-requires */

const translated = { locale: 'en', languages: ['fr', 'pt-br', 'de-x-informal'] }

function testOnlyTheFormsLanguagesAreRecorded() {
  assert.strictEqual(getSubmissionLanguage('fr', translated), 'fr')
  assert.strictEqual(getSubmissionLanguage('PT_BR', translated), 'pt-br')
  assert.strictEqual(getSubmissionLanguage('en', translated), 'en')
  assert.strictEqual(getSubmissionLanguage('de', translated), undefined)
  assert.strictEqual(getSubmissionLanguage('<script>', translated), undefined)
  assert.strictEqual(getSubmissionLanguage(undefined, translated), undefined)
  assert.strictEqual(getSubmissionLanguage(42, translated), undefined)
  // A form in one language doesn't record it on every response
  assert.strictEqual(getSubmissionLanguage('en', { locale: 'en', languages: [] }), undefined)
  assert.strictEqual(getSubmissionLanguage('en', { locale: 'en', languages: ['en'] }), undefined)
  // A primary language saved in another case or form still matches
  assert.strictEqual(
    getSubmissionLanguage('pt-br', { locale: 'pt_BR', languages: ['en'] }),
    'pt-br'
  )
  assert.strictEqual(hasFormTranslations({ locale: 'pt-BR', languages: ['pt-br'] }), false)
  const confirmed = { ...translated, sourceLanguage: 'es' }
  assert.strictEqual(getSubmissionLanguage('es', confirmed), 'es')
  assert.strictEqual(getSubmissionLanguage('en', confirmed), undefined)
  assert.strictEqual(hasFormTranslations(translated), true)
  assert.strictEqual(hasFormTranslations(undefined), false)
}

async function testTheResponseIsSavedWithItsLanguage() {
  const stored: Record<string, any>[] = []
  const now = Math.floor(Date.now() / 1_000)
  const form = {
    id: 'form_1',
    teamId: 'team_1',
    name: 'Form',
    suspended: false,
    fields: [{ id: 'name', title: 'Name', kind: FieldKindEnum.SHORT_TEXT }],
    hiddenFields: [],
    logics: [],
    variables: [],
    settings: { active: true, captchaKind: CaptchaKindEnum.NONE, ...translated }
  }
  const resolver = new CompleteSubmissionResolver(
    {
      decryptToken: () => ({ formId: 'form_1', timestamp: now }),
      assertOpenToken: () => now
    } as any,
    { findById: async () => form } as any,
    {
      createWithinQuota: async (submission: Record<string, any>) => {
        stored.push(submission)
        return 'submission_1'
      },
      countInForm: async () => 0
    } as any,
    { checkIp: async () => undefined } as any,
    { addQueue: () => undefined } as any,
    { addQueue: () => undefined } as any,
    {} as any
  )

  for (const language of ['en', 'fr', 'de-x-informal', 'original', undefined]) {
    await resolver.completeSubmission(
      { ip: '203.0.113.10', deviceId: 'device_1', lang: 'en', userAgent: {} as any },
      'anonymous_1',
      {
        formId: 'form_1',
        answers: { name: 'Ada' },
        hiddenFields: [],
        openToken: 'encrypted-token',
        language
      }
    )
  }

  assert.deepStrictEqual(
    stored.map(submission => submission.language),
    ['en', 'fr', 'de-x-informal', undefined, undefined]
  )
}

async function testCsvAndWebhookCarryTheLanguage(language: string) {
  const fields = [{ id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: 'Name' }]
  const submission = {
    id: 'submission_1',
    answers: [{ id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: 'Name', value: 'Ada' }],
    hiddenFields: [],
    variables: [],
    startAt: 1_700_000_000,
    endAt: 1_700_000_060,
    language
  }
  const without = await new ExportFileService().csv(fields, [], [submission])
  const withLanguage = await new ExportFileService().csv(fields, [], [submission], false, true)

  assert.ok(!without.includes('Language'))
  assert.ok(withLanguage.split('\n')[0].endsWith('"Language"'))
  assert.ok(withLanguage.split('\n')[1].endsWith(`"${language}"`))

  const form = { id: 'form_1', name: 'Form', fields: [], settings: translated }

  assert.strictEqual(webhookPayload(submission, form).language, language)
  assert.ok(!('language' in webhookPayload({ ...submission, language: undefined }, form)))
}

async function testTheRestApiReturnsTheLanguage() {
  const service = new RestApiService(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {
      findByFormId: async () => ({
        id: '0123456789abcdef01234567',
        formId: 'form_1',
        status: SubmissionStatusEnum.PUBLIC,
        answers: [],
        language: 'fr'
      })
    } as any
  )
  service.submissionForm = async () => ({ id: 'form_1' })

  const submission = await service.getSubmission({} as any, 'form_1', '0123456789abcdef01234567')

  assert.strictEqual(submission.language, 'fr')
}

async function run() {
  testOnlyTheFormsLanguagesAreRecorded()
  await testTheResponseIsSavedWithItsLanguage()
  for (const language of ['fr', 'de', 'de-x-informal']) {
    await testCsvAndWebhookCarryTheLanguage(language)
  }
  await testTheRestApiReturnsTheLanguage()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
