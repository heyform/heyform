import assert from 'assert'

// The resolvers read the key when they're loaded, so load them only after setting the key
process.env.FORM_ENCRYPTION_KEY ||= 'test-form-encryption-key'

const PASSWORD = 'secret'

async function setup() {
  const { aesDecryptObject, passwordHash } = await import('../src/utils')
  const { FormService } = await import('../src/service/form.service')
  const { PublicFormResolver } = await import('../src/resolver/form/form-detail.resolver')
  const { FormPasswordResolver } = await import('../src/resolver/endpoint/form-password.resolver')

  const hash = await passwordHash(PASSWORD, 4)
  const form = {
    id: 'form_1',
    teamId: 'team_1',
    projectId: 'project_1',
    memberId: 'member_1',
    name: 'Survey',
    fields: [
      {
        id: 'q1',
        kind: 'multiple_choice',
        title: ['Private question'],
        properties: { score: 5, choices: [{ id: 'c1', label: 'A', score: 1, isExpected: true }] }
      }
    ],
    hiddenFields: [{ id: 'h1', name: 'Private value' }],
    logics: [{ fieldId: 'q1', payloads: [] }],
    variables: [{ id: 'v1', name: 'score', kind: 'number', value: 0 }],
    settings: { active: true, requirePassword: true, password: hash, locale: 'en' },
    translations: { 'zh-cn': { q1: { title: ['私密问题'] } } },
    themeSettings: { theme: { fontFamily: 'Inter' } }
  }
  const formService = new FormService(
    { findById: async () => structuredClone(form) } as any,
    { findById: async () => ({ removeBranding: false }) } as any,
    null,
    null
  )
  let pageConfigLoads = 0
  const integrationService = {
    findPageConfigs: async () => {
      pageConfigLoads++
      return { analytics: { siteId: 'site_1' } }
    }
  } as any

  return {
    aesDecryptObject,
    hash,
    publicForm: new PublicFormResolver(formService, integrationService),
    password: new FormPasswordResolver(formService, integrationService),
    pageConfigLoads: () => pageConfigLoads
  }
}

async function testLockedFormHasNoContent() {
  const { publicForm, pageConfigLoads } = await setup()
  const result = await publicForm.publicForm({ formId: 'form_1' })

  assert.deepStrictEqual(result.settings, {
    active: true,
    requirePassword: true,
    languages: [],
    locale: 'en'
  })
  assert.deepStrictEqual(result.fields, [])
  assert.deepStrictEqual(result.drafts, [])
  assert.deepStrictEqual(result.hiddenFields, [])
  assert.deepStrictEqual(result.logics, [])
  assert.deepStrictEqual(result.variables, [])
  assert.deepStrictEqual(result.translations, {})
  assert.deepStrictEqual(result.integrations, {})
  assert.strictEqual(result.name, 'Survey')
  assert.strictEqual(pageConfigLoads(), 0)
}

async function testWrongPasswordIsRejected() {
  const { password } = await setup()

  await assert.rejects(
    password.unlockPublicForm('anon_1', { formId: 'form_1', password: 'wrong' }),
    /The password does not match/
  )
}

async function testRightPasswordUnlocksTheForm() {
  const { aesDecryptObject, hash, password, pageConfigLoads } = await setup()
  const { passwordToken, form } = await password.unlockPublicForm('anon_1', {
    formId: 'form_1',
    password: PASSWORD
  })

  const token = aesDecryptObject(passwordToken, process.env.FORM_ENCRYPTION_KEY)
  assert.strictEqual(token.formId, 'form_1')
  assert.strictEqual(token.anonymousId, 'anon_1')
  assert.strictEqual(token.passwordHash, hash)

  assert.deepStrictEqual(
    form.fields.map(field => field.id),
    ['q1']
  )
  assert.strictEqual(form.fields[0].properties.score, undefined)
  assert.strictEqual(form.fields[0].properties.choices[0].score, undefined)
  assert.strictEqual(form.fields[0].properties.choices[0].isExpected, undefined)
  assert.deepStrictEqual(form.hiddenFields, [{ id: 'h1', name: 'Private value' }])
  assert.strictEqual(form.logics.length, 1)
  assert.strictEqual(form.variables.length, 1)
  assert.strictEqual(form.settings.requirePassword, true)
  assert.strictEqual(form.settings.password, undefined)
  assert.deepStrictEqual(form.integrations, { analytics: { siteId: 'site_1' } })
  assert.strictEqual(pageConfigLoads(), 1)
}

async function run() {
  await testLockedFormHasNoContent()
  await testWrongPasswordIsRejected()
  await testRightPasswordUnlocksTheForm()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
