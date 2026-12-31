import { FormStatusEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'
import bcrypt from 'bcrypt'
import { validateSync } from 'class-validator'

import { UpdateFormResolver } from '../src/resolver/form/update-form.resolver'
import { RestApiService } from '../src/rest-api/rest-api.service'
import { FormService } from '../src/service/form.service'

import { formWrites } from './repository/form-fixture'

const { UpdateFormInput } = require('@graphql')

function createResolver() {
  let updates: Record<string, any> | undefined
  let translateQueueArgs: Array<{
    formId: string
    teamId: string
    userId: string
    languages: string[]
  }> = []

  let reserved: { teamId: string; userId: string } | undefined
  const formService = {
    updateSettings: FormService.prototype.updateSettings,
    get forms() {
      return formWrites(this)
    },
    update: async (_formId: string, payload: Record<string, any>) => {
      updates = payload
      return true
    },
    reserveTranslations: async (teamId: string, userId: string, languages: string[]) => {
      reserved = { teamId, userId }
      return languages
    },
    queueTranslations: async (formId: string, languages: string[]) => {
      // The job only translates a language the form has, so it must be saved first
      assert.ok(updates, 'translations queued before the languages were saved')
      translateQueueArgs.push({ formId, ...reserved!, languages })
    }
  }
  const resolver = new UpdateFormResolver(formService as any)

  return {
    resolver,
    getUpdates: () => updates,
    getTranslateQueueArgs: () => translateQueueArgs
  }
}

const TEST_USER = { id: 'user_1' }

async function testClearsShareSettings() {
  const { resolver, getUpdates } = createResolver()
  const form = { settings: { metaTitle: 'Old title', metaDescription: 'Old text' } } as any
  await resolver.updateForm(form, TEST_USER as any, { formId: 'form_1', metaTitle: '' })
  assert.strictEqual(getUpdates()['settings.metaTitle'], null)
  assert.ok(!('settings.metaDescription' in getUpdates()))
  assert.ok(!('settings.metaOGImageUrl' in getUpdates()))

  await resolver.updateForm(form, TEST_USER as any, {
    formId: 'form_1',
    metaTitle: ' New title ',
    metaDescription: '  ',
    metaOGImageUrl: null
  })
  assert.strictEqual(getUpdates()['settings.metaTitle'], 'New title')
  assert.strictEqual(getUpdates()['settings.metaDescription'], null)
  assert.strictEqual(getUpdates()['settings.metaOGImageUrl'], null)
}

async function testPersistsEmptyLanguagesArray() {
  const { resolver, getUpdates, getTranslateQueueArgs } = createResolver()

  await resolver.updateForm(
    {
      settings: {
        languages: ['fr', 'ja']
      }
    } as any,
    TEST_USER as any,
    {
      formId: 'form_1',
      languages: []
    } as any
  )

  assert.deepStrictEqual(getUpdates()?.['settings.languages'], [])
  assert.strictEqual(getTranslateQueueArgs().length, 0)
}

async function testOmitsLanguagesWhenInputIsNotArray() {
  const { resolver, getUpdates } = createResolver()

  await resolver.updateForm(
    {
      settings: {
        languages: ['fr']
      }
    } as any,
    TEST_USER as any,
    {
      formId: 'form_2'
    } as any
  )

  assert.strictEqual(
    Object.prototype.hasOwnProperty.call(getUpdates() || {}, 'settings.languages'),
    false
  )
}

async function testNullLanguagesResetsToEmptyArray() {
  const { resolver, getUpdates } = createResolver()

  await resolver.updateForm(
    {
      settings: {
        languages: ['fr']
      }
    } as any,
    TEST_USER as any,
    {
      formId: 'form_3',
      languages: null
    } as any
  )

  assert.deepStrictEqual(getUpdates()?.['settings.languages'], [])
}

async function testAllowArchiveFalseOnlyUpdatesSettings() {
  const { resolver, getUpdates } = createResolver()

  await resolver.updateForm(
    {
      settings: {
        allowArchive: true
      }
    } as any,
    TEST_USER as any,
    {
      formId: 'form_4',
      name: 'Renamed Form',
      allowArchive: false
    } as any
  )

  assert.strictEqual(getUpdates()?.name, 'Renamed Form')
  assert.strictEqual(getUpdates()?.['settings.allowArchive'], false)
}

async function testQueuesOnlyNewSupportedLanguages() {
  const { resolver, getUpdates, getTranslateQueueArgs } = createResolver()

  await resolver.updateForm(
    {
      teamId: 'team_1',
      settings: { languages: ['fr'] }
    } as any,
    TEST_USER as any,
    {
      formId: 'form_5',
      languages: ['fr', 'ja', 'ja', 'not-supported']
    } as any
  )

  assert.deepStrictEqual(getUpdates()?.['settings.languages'], ['fr', 'ja'])
  assert.deepStrictEqual(getTranslateQueueArgs(), [
    { formId: 'form_5', teamId: 'team_1', userId: 'user_1', languages: ['ja'] }
  ])
}

async function testHashesFormPasswordBeforePersistence() {
  const { resolver, getUpdates } = createResolver()

  await resolver.updateForm(
    { settings: {} } as any,
    TEST_USER as any,
    { formId: 'form_6', password: 'FormSecret123!' } as any
  )

  const stored = getUpdates()?.['settings.password']
  assert.notStrictEqual(stored, 'FormSecret123!')
  assert.strictEqual(await bcrypt.compare('FormSecret123!', stored), true)
}

async function testSavesTheLanguageSwitcherSetting() {
  const { resolver, getUpdates } = createResolver()

  await resolver.updateForm(
    { settings: {} } as any,
    TEST_USER as any,
    {
      formId: 'form_6',
      enableLanguageSwitcher: true
    } as any
  )
  assert.strictEqual(getUpdates()?.['settings.enableLanguageSwitcher'], true)

  await resolver.updateForm(
    { settings: {} } as any,
    TEST_USER as any,
    {
      formId: 'form_6',
      enableLanguageSwitcher: false
    } as any
  )
  assert.strictEqual(getUpdates()?.['settings.enableLanguageSwitcher'], false)
}

async function testSavesTheAutoAdvanceSetting() {
  const { resolver, getUpdates } = createResolver()

  for (const enableAutoAdvance of [true, false]) {
    await resolver.updateForm(
      { settings: {} } as any,
      TEST_USER as any,
      {
        formId: 'form_7',
        enableAutoAdvance
      } as any
    )
    assert.strictEqual(getUpdates()?.['settings.enableAutoAdvance'], enableAutoAdvance)
  }

  // The REST API takes the same setting, as a boolean only
  const writes: Record<string, unknown>[] = []
  const service = new RestApiService(
    null,
    null,
    null,
    null,
    {
      findById: async () => ({
        teamId: 'team',
        projectId: 'project',
        status: FormStatusEnum.NORMAL,
        settings: {}
      }),
      updateSettings: FormService.prototype.updateSettings,
      get forms() {
        return formWrites(this)
      },
      update: async (_id, changes) => writes.push(changes)
    } as any,
    null,
    null,
    null
  )
  const principal = {
    scopes: ['forms:read', 'forms:write'],
    workspaces: new Map([
      ['team', { scopes: ['forms:read', 'forms:write'], projectIds: new Set(['project']) }]
    ])
  } as any

  await service.updateSettings(principal, 'form', { enableAutoAdvance: true })
  assert.deepStrictEqual(writes.pop(), { 'settings.enableAutoAdvance': true })

  // Respondents' renderer reads it from the public form
  const formService = new FormService(
    {
      findById: async () => ({
        settings: { active: true, enableAutoAdvance: true },
        fields: [],
        toObject: () => ({})
      })
    } as any,
    { findById: async () => ({}) } as any,
    null,
    null,
    null,
    null
  )
  const publicForm = await formService.findPublicForm('form_1')
  assert.strictEqual(publicForm.settings.enableAutoAdvance, true)
}

async function testSavesTheSubmitButtonText() {
  const input = Object.assign(new UpdateFormInput(), {
    enableSubmitButtonText: true,
    submitButtonText: 'Get my estimate'
  })
  assert.deepStrictEqual(validateSync(input), [])
  input.submitButtonText = 'x'.repeat(41)
  input.enableSubmitButtonText = 'true'
  assert.ok(validateSync(input).some(error => error.property === 'submitButtonText'))
  assert.ok(validateSync(input).some(error => error.property === 'enableSubmitButtonText'))

  const { resolver, getUpdates } = createResolver()
  const settings = { submitButtonText: 'Get my estimate' }
  const update = (input: Record<string, unknown>) =>
    resolver.updateForm({ settings } as any, TEST_USER as any, { formId: 'form_8', ...input })

  await update({ enableSubmitButtonText: true, submitButtonText: '  Get my estimate ' })
  assert.deepStrictEqual(getUpdates(), {
    'settings.enableSubmitButtonText': true,
    'settings.submitButtonText': 'Get my estimate'
  })
  await update({ enableSubmitButtonText: false })
  assert.deepStrictEqual(getUpdates(), { 'settings.enableSubmitButtonText': false })

  await update({ submitButtonText: '  ' })
  assert.deepStrictEqual(getUpdates(), { 'settings.submitButtonText': '' })

  const writes: Record<string, unknown>[] = []
  const service = new RestApiService(
    null,
    null,
    null,
    null,
    {
      findById: async () => ({
        teamId: 'team',
        projectId: 'project',
        status: FormStatusEnum.NORMAL,
        settings: { ...settings, enableSubmitButtonText: false },
        get: () => undefined
      }),
      updateSettings: FormService.prototype.updateSettings,
      get forms() {
        return formWrites(this)
      },
      update: async (_id, changes) => writes.push(changes)
    } as any,
    null,
    null,
    null
  )
  const principal = {
    scopes: ['forms:read', 'forms:write'],
    workspaces: new Map([
      ['team', { scopes: ['forms:read', 'forms:write'], projectIds: new Set(['project']) }]
    ])
  } as any

  await service.updateSettings(principal, 'form', {
    enableSubmitButtonText: true,
    submitButtonText: ' Get my estimate '
  })
  assert.deepStrictEqual(writes.pop(), {
    'settings.enableSubmitButtonText': true,
    'settings.submitButtonText': 'Get my estimate'
  })
  await service.updateSettings(principal, 'form', { enableSubmitButtonText: false })
  assert.deepStrictEqual(writes.pop(), { 'settings.enableSubmitButtonText': false })
  const authorForm = await service.getForm(principal, 'form')
  assert.strictEqual(authorForm.settings.enableSubmitButtonText, false)
  assert.strictEqual(authorForm.settings.submitButtonText, 'Get my estimate')
  await assert.rejects(
    service.updateSettings(principal, 'form', { enableSubmitButtonText: 'true' }),
    /unsupported setting: enableSubmitButtonText/
  )
  await service.updateSettings(principal, 'form', { submitButtonText: '' })
  assert.deepStrictEqual(writes.pop(), { 'settings.submitButtonText': '' })
  for (const submitButtonText of ['x'.repeat(41), 42, null]) {
    await assert.rejects(
      service.updateSettings(principal, 'form', { submitButtonText }),
      /unsupported setting: submitButtonText/
    )
  }

  const publicSettings = {
    active: true,
    enableSubmitButtonText: true,
    submitButtonText: ' Get my estimate ',
    languages: ['fr']
  }
  const formService = new FormService(
    {
      findById: async () => ({
        settings: publicSettings,
        fields: [],
        translations: { fr: { '@form': { submitButtonText: 'Recevoir mon estimation' } } },
        toObject: () => ({})
      })
    } as any,
    { findById: async () => ({}) } as any,
    null,
    null,
    null,
    null
  )
  let publicForm = await formService.findPublicForm('form_1')
  assert.strictEqual(publicForm.settings.enableSubmitButtonText, true)
  assert.strictEqual(publicForm.settings.submitButtonText, 'Get my estimate')
  assert.strictEqual(
    publicForm.translations.fr['@form'].submitButtonText,
    'Recevoir mon estimation'
  )

  publicSettings.enableSubmitButtonText = false
  publicForm = await formService.findPublicForm('form_1')
  assert.strictEqual(publicForm.settings.enableSubmitButtonText, false)
  assert.ok(!('submitButtonText' in publicForm.settings))
  assert.deepStrictEqual(publicForm.translations, {})
  assert.strictEqual(publicSettings.submitButtonText, ' Get my estimate ')

  publicSettings.enableSubmitButtonText = true
  assert.strictEqual(
    (await formService.findPublicForm('form_1')).settings.submitButtonText,
    'Get my estimate'
  )
  publicSettings.active = false
  publicForm = await formService.findPublicForm('form_1')
  assert.ok(!('submitButtonText' in publicForm.settings))
  assert.deepStrictEqual(publicForm.translations, {})
}

async function testUpdatesSourceAndTargetLanguagesWithoutTranslating() {
  const input = Object.assign(new UpdateFormInput(), {
    sourceLanguage: 'fr',
    languages: ['en']
  })
  assert.deepStrictEqual(validateSync(input), [])
  input.sourceLanguage = 'original'
  assert.ok(validateSync(input).some(error => error.property === 'sourceLanguage'))
  input.languages = ['original']
  assert.ok(validateSync(input).some(error => error.property === 'languages'))

  const { resolver, getUpdates, getTranslateQueueArgs } = createResolver()
  const form = { settings: { locale: 'en', languages: ['fr'] } } as any
  const update = (input: Record<string, unknown>) =>
    resolver.updateForm(form, TEST_USER as any, { formId: 'form_1', ...input })

  await update({ languages: [] })
  assert.deepStrictEqual(getUpdates(), { 'settings.languages': [] })
  assert.deepStrictEqual(getTranslateQueueArgs(), [])

  form.settings.languages.push('FR')
  await update({ sourceLanguage: 'fr', locale: 'fr' })
  assert.deepStrictEqual(getUpdates(), {
    'settings.sourceLanguage': 'fr',
    'settings.locale': 'fr',
    $pull: { 'settings.languages': { $in: ['fr', 'FR'] } }
  })
  form.settings.sourceLanguage = 'en'
  await assert.rejects(update({ sourceLanguage: 'fr', locale: 'fr' }), /translation target/)
  delete form.settings.sourceLanguage
  form.settings.languages.push('en')
  await update({ sourceLanguage: 'en', locale: 'en' })
  assert.deepStrictEqual(getUpdates(), {
    'settings.sourceLanguage': 'en',
    'settings.locale': 'en',
    $pull: { 'settings.languages': { $in: ['en'] } }
  })
  await update({ languages: ['en', 'fr'] })
  assert.deepStrictEqual(getUpdates(), { 'settings.languages': ['fr'] })
  assert.deepStrictEqual(getTranslateQueueArgs(), [])
  await update({ sourceLanguage: 'de', locale: 'de' })
  assert.deepStrictEqual(getUpdates(), {
    'settings.sourceLanguage': 'de',
    'settings.locale': 'de'
  })
}

async function testRestApiSetsSourceLanguage() {
  const form = {
    teamId: 'team',
    projectId: 'project',
    status: FormStatusEnum.NORMAL,
    get: () => undefined,
    settings: { locale: 'en', languages: ['en', 'fr'] }
  }
  const writes: Record<string, unknown>[] = []
  const service = new RestApiService(
    null,
    null,
    null,
    null,
    {
      findById: async () => form,
      updateSettings: FormService.prototype.updateSettings,
      get forms() {
        return formWrites(this)
      },
      update: async (_id, changes) => writes.push(changes)
    } as any,
    null,
    null,
    null
  )
  const principal = {
    scopes: ['forms:read', 'forms:write'],
    workspaces: new Map([
      ['team', { scopes: ['forms:read', 'forms:write'], projectIds: new Set(['project']) }]
    ])
  } as any

  assert.deepStrictEqual((await service.getForm(principal, 'form')).settings, {
    locale: 'en',
    sourceLanguage: undefined,
    languages: ['fr']
  })
  await assert.rejects(service.updateSettings(principal, 'form', { sourceLanguage: 'original' }))
  await service.updateSettings(principal, 'form', { sourceLanguage: 'fr' })
  assert.deepStrictEqual(writes.pop(), {
    'settings.sourceLanguage': 'fr',
    $pull: { 'settings.languages': { $in: ['fr'] } }
  })
  await service.updateSettings(principal, 'form', { sourceLanguage: 'en', locale: 'en' })
  assert.deepStrictEqual(writes.pop(), {
    'settings.sourceLanguage': 'en',
    'settings.locale': 'en',
    $pull: { 'settings.languages': { $in: ['en'] } }
  })
}

async function run() {
  await testClearsShareSettings()
  await testRestApiSetsSourceLanguage()
  await testUpdatesSourceAndTargetLanguagesWithoutTranslating()
  await testPersistsEmptyLanguagesArray()
  await testOmitsLanguagesWhenInputIsNotArray()
  await testNullLanguagesResetsToEmptyArray()
  await testAllowArchiveFalseOnlyUpdatesSettings()
  await testQueuesOnlyNewSupportedLanguages()
  await testHashesFormPasswordBeforePersistence()
  await testSavesTheLanguageSwitcherSetting()
  await testSavesTheAutoAdvanceSetting()
  await testSavesTheSubmitButtonText()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
