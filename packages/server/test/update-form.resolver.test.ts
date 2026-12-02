import { FormStatusEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'
import bcrypt from 'bcrypt'
import { validateSync } from 'class-validator'

import { UpdateFormResolver } from '../src/resolver/form/update-form.resolver'
import { RestApiService } from '../src/rest-api/rest-api.service'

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

async function testSetsDefaultLanguageWithoutTranslatingOrChangingSource() {
  const input = Object.assign(new UpdateFormInput(), {
    sourceLanguage: 'fr',
    defaultLanguage: 'en',
    languages: ['en']
  })
  assert.deepStrictEqual(validateSync(input), [])
  input.sourceLanguage = 'original'
  assert.ok(validateSync(input).some(error => error.property === 'sourceLanguage'))
  input.languages = ['original']
  assert.ok(validateSync(input).some(error => error.property === 'languages'))

  const { resolver, getUpdates, getTranslateQueueArgs } = createResolver()
  const form = { settings: { locale: 'en', languages: ['fr'], defaultLanguage: 'fr' } } as any
  const update = (input: Record<string, unknown>) =>
    resolver.updateForm(form, TEST_USER as any, { formId: 'form_1', ...input })

  for (const defaultLanguage of ['fr', 'en']) {
    await update({ defaultLanguage })
    assert.deepStrictEqual(getUpdates(), { 'settings.defaultLanguage': defaultLanguage })
  }
  await assert.rejects(update({ defaultLanguage: 'de' }), /form languages/)
  await assert.rejects(update({ languages: [], defaultLanguage: 'fr' }), /form languages/)
  await update({ languages: [] })
  assert.deepStrictEqual(getUpdates(), {
    'settings.languages': [],
    'settings.defaultLanguage': 'en'
  })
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
  form.settings.defaultLanguage = 'en'
  await update({ sourceLanguage: 'de', locale: 'de' })
  assert.deepStrictEqual(getUpdates(), {
    'settings.sourceLanguage': 'de',
    'settings.locale': 'de'
  })
}

async function testRestApiSetsContentDefault() {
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
      update: async (_id, changes) => writes.push(changes)
    } as any,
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
    defaultLanguage: 'en',
    languages: ['fr']
  })
  for (const defaultLanguage of ['fr', 'en']) {
    await service.updateSettings(principal, 'form', { defaultLanguage })
    assert.deepStrictEqual(writes.pop(), { 'settings.defaultLanguage': defaultLanguage })
  }
  await assert.rejects(service.updateSettings(principal, 'form', { defaultLanguage: 'de' }))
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
  await testRestApiSetsContentDefault()
  await testSetsDefaultLanguageWithoutTranslatingOrChangingSource()
  await testPersistsEmptyLanguagesArray()
  await testOmitsLanguagesWhenInputIsNotArray()
  await testNullLanguagesResetsToEmptyArray()
  await testAllowArchiveFalseOnlyUpdatesSettings()
  await testQueuesOnlyNewSupportedLanguages()
  await testHashesFormPasswordBeforePersistence()
  await testSavesTheLanguageSwitcherSetting()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
