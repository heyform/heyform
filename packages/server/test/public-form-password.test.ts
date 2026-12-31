import assert from 'assert'

// The resolvers read the key when they're loaded, so load them only after setting the key
process.env.FORM_ENCRYPTION_KEY ||= 'test-form-encryption-key'

const PASSWORD = 'secret'
const IP = '203.0.113.10'

async function setup() {
  const { aesDecryptObject, passwordHash } = await import('../src/utils')
  const { FormService } = await import('../src/service/form.service')
  const { AuthService } = await import('../src/service/auth.service')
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
    settings: {
      active: true,
      requirePassword: true,
      password: hash,
      locale: 'en',
      metaTitle: 'Private'
    },
    translations: { 'zh-cn': { q1: { title: ['私密问题'] } } },
    themeSettings: { theme: { fontFamily: 'Inter' } }
  }
  const formService = new FormService(
    { findById: async (id: string) => ({ ...structuredClone(form), id }) } as any,
    { findById: async () => ({ removeBranding: false }) } as any,
    null,
    null,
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

  const counts = new Map<string, number>()
  const authService = new AuthService(
    {} as any,
    {
      incrementWithExpiry: async (key: string) => {
        const count = (counts.get(key) ?? 0) + 1
        counts.set(key, count)
        return count
      },
      del: async (key: string) => counts.delete(key)
    } as any,
    {} as any
  )

  return {
    aesDecryptObject,
    hash,
    publicForm: new PublicFormResolver(formService, integrationService),
    password: new FormPasswordResolver(formService, integrationService, authService),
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
    password.unlockPublicForm('anon_1', { formId: 'form_1', password: 'wrong' }, IP),
    /The password does not match/
  )
}

async function testConcurrentPasswordChecksShareTheLimit() {
  const { password } = await setup()
  const wrong = { formId: 'form_1', password: 'wrong' }
  const right = { ...wrong, password: PASSWORD }
  const attempts = await Promise.allSettled(
    Array.from({ length: 20 }, (_, i) =>
      i % 2
        ? password.unlockPublicForm('anon_1', wrong, IP)
        : password.verifyFormPassword('anon_1', wrong, IP)
    )
  )
  const errors = attempts.flatMap(result =>
    result.status === 'rejected' ? [result.reason.message] : []
  )
  assert.strictEqual(errors.filter(message => message === 'The password does not match').length, 5)
  assert.strictEqual(errors.filter(message => message.startsWith('Limit exceeded')).length, 15)

  await assert.rejects(password.verifyFormPassword('anon_2', right, IP), /Limit exceeded/)
  await password.verifyFormPassword('anon_1', right, '203.0.113.11')
  await password.verifyFormPassword('anon_1', { ...right, formId: 'form_2' }, IP)

  // Without an IP the anonymous ID is the source. A success resets the budget.
  await assert.rejects(password.verifyFormPassword('anon_1', wrong, ''), /does not match/)
  await password.verifyFormPassword('anon_1', right, '')
  for (let i = 0; i < 5; i++) {
    await assert.rejects(password.verifyFormPassword('anon_1', wrong, ''), /does not match/)
  }
  await assert.rejects(password.verifyFormPassword('anon_1', right, ''), /Limit exceeded/)
  await password.verifyFormPassword('anon_2', right, '')
}

async function testRightPasswordUnlocksTheForm() {
  const { aesDecryptObject, hash, password, pageConfigLoads } = await setup()
  const { passwordToken, form } = await password.unlockPublicForm(
    'anon_1',
    { formId: 'form_1', password: PASSWORD },
    IP
  )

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
  await testConcurrentPasswordChecksShareTheLimit()
  await testRightPasswordUnlocksTheForm()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
