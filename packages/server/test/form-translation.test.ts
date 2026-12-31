import { FieldKindEnum, FormField } from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import { FormTranslationsResolver } from '../src/resolver/form/form-translations.resolver'
import { FormService } from '../src/service/form.service'
import {
  getClosedFormTranslations,
  getConditionalTranslationWrites,
  getOutdatedTranslationUpdates,
  getPendingTranslations,
  getPublicTranslations,
  getReturnedTranslations,
  getSubmissionLanguage,
  getTranslationChanges,
  getTranslationPathResets,
  hasFormTranslations,
  normalizeTranslationLanguages,
  toStoredTranslation
} from '../src/utils/translation'
import { fakeModel, modelService } from './ai-model'
import { MAX_PLACEHOLDER_LENGTH, getFormTranslationSource } from '@heyform-inc/answer-utils'

import { TranslateFormQueue, chunkTranslations } from '../src/queue/translate-form.queue'
import { formWrites } from './repository/form-fixture'

function testSourceIncludesQuestionsInsideGroups() {
  const fields: FormField[] = [
    { id: 'top', kind: FieldKindEnum.SHORT_TEXT, title: ['Top'] },
    {
      id: 'group',
      kind: FieldKindEnum.GROUP,
      title: ['Group'],
      properties: {
        fields: [
          { id: 'nested', kind: FieldKindEnum.LONG_TEXT, title: ['Nested'], description: ['Help'] }
        ]
      }
    }
  ]

  assert.deepStrictEqual(getFormTranslationSource(fields), {
    top: { title: 'Top' },
    group: { title: 'Group' },
    nested: { title: 'Nested', description: 'Help' }
  })
}

// A choice question without a title or description used to crash the job
function testChoicesAreSentWithoutATitle() {
  const fields: FormField[] = [
    {
      id: 'choice',
      kind: FieldKindEnum.MULTIPLE_CHOICE,
      properties: {
        choices: [
          { id: 'a', label: 'Apple' },
          { id: 'b', label: 'Banana' }
        ]
      }
    },
    { id: 'blank', kind: FieldKindEnum.SHORT_TEXT }
  ]

  assert.deepStrictEqual(getFormTranslationSource(fields), {
    choice: { choices: { a: 'Apple', b: 'Banana' } }
  })
  assert.deepStrictEqual(getFormTranslationSource(undefined), {})
}

// The settings page offers Spanish, so the server must keep it
function testSpanishIsATranslationLanguage() {
  assert.deepStrictEqual(normalizeTranslationLanguages(['es', 'ES']), ['es'])
}

// Every language the form renderer has text for can be a translation
function testRendererLanguagesAreTranslationLanguages() {
  assert.deepStrictEqual(
    normalizeTranslationLanguages(['id', 'cs', 'tr', 'ru', 'RU', 'sv', 'SV']),
    ['id', 'cs', 'tr', 'ru', 'sv']
  )
  assert.deepStrictEqual(normalizeTranslationLanguages(['en-GB']), ['en-gb'])
}

// American and British English are two languages, so either can translate a form in the other
function testBothEnglishesAreSeparateLanguages() {
  for (const [locale, other] of [
    ['en', 'en-gb'],
    ['en-GB', 'en']
  ]) {
    const settings = { locale, languages: [other] }

    assert.strictEqual(hasFormTranslations(settings), true)
    assert.strictEqual(getSubmissionLanguage(other, settings), other)
    assert.strictEqual(getSubmissionLanguage(locale, settings), locale.toLowerCase())
  }
}

function testOnlyTranslationsOfChangedTextAreCleared() {
  const choice = (label: string): FormField => ({
    id: 'choice',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title: ['Fruit'],
    properties: {
      choices: [
        { id: 'a', label },
        { id: 'b', label: 'Kiwi' }
      ]
    }
  })
  const nested = (title: string): FormField => ({
    id: 'group',
    kind: FieldKindEnum.GROUP,
    title: ['Group'],
    properties: { fields: [{ id: 'nested', kind: FieldKindEnum.SHORT_TEXT, title: [title] }] }
  })
  const kept: FormField = { id: 'kept', kind: FieldKindEnum.SHORT_TEXT, title: ['Same'] }
  const translations = {
    fr: {
      choice: { title: 'Fruit', choices: { a: 'Pomme', b: 'Kiwi' } },
      nested: { title: 'Avant' },
      kept: { title: 'Pareil' }
    },
    de: { kept: { title: 'Gleich' } }
  }

  // Only the strings whose text changed, not the rest of their field
  assert.deepStrictEqual(
    getOutdatedTranslationUpdates(
      [choice('Apple'), nested('Before'), kept],
      [choice('Pear'), nested('After'), kept, { id: 'new', kind: FieldKindEnum.SHORT_TEXT }],
      translations
    ),
    [
      { language: 'fr', path: ['choice', 'choices', 'a'], value: null },
      { language: 'fr', path: ['nested', 'title'], value: null }
    ]
  )
  // A question whose text was all removed loses its translation too
  assert.deepStrictEqual(
    getOutdatedTranslationUpdates(
      [kept],
      [{ id: 'kept', kind: FieldKindEnum.SHORT_TEXT }],
      translations
    ),
    [
      { language: 'fr', path: ['kept', 'title'], value: null },
      { language: 'de', path: ['kept', 'title'], value: null }
    ]
  )
  assert.deepStrictEqual(getOutdatedTranslationUpdates([kept], [kept], translations), [])
  // A string that records its source is checked when the form is shown, so it's kept, while an
  // older string in the same entry is cleared
  assert.deepStrictEqual(
    getOutdatedTranslationUpdates(
      [choice('Apple'), nested('Before')],
      [choice('Pear'), nested('After')],
      {
        fr: {
          choice: { choices: { a: 'Pomme' }, _source: { choices: { a: 'Apple' } } },
          nested: { title: 'Avant', description: 'Aide', _source: { description: 'Help' } }
        }
      }
    ),
    [{ language: 'fr', path: ['nested', 'title'], value: null }]
  )
  // A cleared entry has nothing to clear
  assert.deepStrictEqual(
    getOutdatedTranslationUpdates([kept], [], { fr: { kept: null } as any }),
    []
  )
  assert.deepStrictEqual(getOutdatedTranslationUpdates([kept], [], undefined), [])
}

const fruit: FormField = {
  id: 'fruit',
  kind: FieldKindEnum.MULTIPLE_CHOICE,
  title: ['Fruit'],
  properties: {
    choices: [
      { id: 'a', label: 'Apple' },
      { id: 'b', label: 'Banana' }
    ]
  }
}

// Auto translate only sends strings without a current translation, so a hand-written one that
// still matches its text is never replaced
function testOnlyMissingAndOutdatedStringsAreTranslated() {
  const source = getFormTranslationSource([
    fruit,
    { id: 'legacy', kind: FieldKindEnum.SHORT_TEXT, title: ['Old AI'] },
    { id: 'done', kind: FieldKindEnum.SHORT_TEXT, title: ['Done'] }
  ])

  assert.deepStrictEqual(
    getPendingTranslations(source, {
      fruit: {
        title: ['Fruit (hand)'],
        choices: { a: 'Pomme', b: 'Banane' },
        _source: { title: 'Fruit', choices: { a: 'Apple', b: 'Plantain' } }
      },
      legacy: { title: ['Vieux'] },
      done: { title: ['Fait'], _source: { title: 'Done' } }
    }),
    {
      // Banana's translation was made from other text; the title is current
      fruit: { choices: { b: 'Banana' } },
      // Saved before sources were recorded
      legacy: { title: 'Old AI' }
    }
  )
  assert.deepStrictEqual(getPendingTranslations(source, undefined), source)
  // Cleared and blank translations are pending too
  assert.deepStrictEqual(
    getPendingTranslations(source, {
      fruit: {
        title: null,
        choices: { a: ' ', b: 'Banane' },
        _source: { title: 'Fruit', choices: { a: 'Apple', b: 'Banana' } }
      },
      legacy: null,
      done: { title: [], _source: { title: 'Done' } }
    }),
    {
      fruit: { title: 'Fruit', choices: { a: 'Apple' } },
      legacy: { title: 'Old AI' },
      done: { title: 'Done' }
    }
  )
}

function testMissingStatusForRichAndPlainText() {
  const source = { q: { title: 'Title', buttonText: 'Next' } }
  for (const title of [null, ' ', '<p>&nbsp;<br></p>', ['  '], [['b', [['br']]]]]) {
    assert.deepStrictEqual(
      getPendingTranslations(source, { q: { title, buttonText: ' ', _source: source.q } }, true),
      source
    )
  }
  assert.deepStrictEqual(
    getPendingTranslations(source, { q: { title: '<b>Title</b>', buttonText: '<br>' } }, true),
    {}
  )
}

async function testTranslateFormQueuesOnlyMissingLanguagesAndCells() {
  const jobs: Array<{ data: any; options: any }> = []
  const charges: number[] = []
  const writes: Array<{ language: string; changes: any[] }> = []
  const requests: any[] = []
  const filled = {
    title: ['Fruits'],
    choices: { a: 'Pomme', b: 'Banane' },
    _source: { title: 'Old title' }
  }
  const blank = [['b', [['br']]]]
  const form: any = {
    teamId: 'team_1',
    settings: { sourceLanguage: 'es', locale: 'en', languages: ['es', 'fr', 'en', 'EN', 'de'] },
    fields: [],
    _drafts: JSON.stringify([fruit]),
    translations: new Map([
      ['fr', { fruit: filled }],
      ['en', { fruit: { ...filled, title: blank } }],
      [
        'de',
        { fruit: { ...filled, title: '<p> &nbsp;<br></p>', choices: { a: ' ', b: 'Banane' } } }
      ]
    ])
  }
  const used: string[] = []
  const models = modelService(
    fakeModel({
      text: ({ prompt }) => {
        requests.push(JSON.parse(prompt))
        return JSON.stringify({ fruit: { ...filled, title: 'Translated' } })
      }
    }),
    used
  )
  const service = new FormService(
    {
      findById: async () => form,
      writeTranslations: async (id, language, changes) => {
        assert.strictEqual(id, 'form_1')
        writes.push({ language, changes })
        return { acknowledged: true, matchedCount: 1 }
      }
    } as any,
    null,
    { add: async (data, options) => jobs.push({ data, options }) } as any,
    { throttler: async (_key, _limit, _ttl, amount) => charges.push(amount) } as any,
    models,
    null
  )
  const resolver = new FormTranslationsResolver(service, models)
  const worker = new TranslateFormQueue(service, models)
  const translate = (language?: string) =>
    resolver.translateForm(
      form,
      { id: 'user_1' } as any,
      language ? { formId: 'form_1', language } : { formId: 'form_1' }
    )
  assert.strictEqual(await translate(), true)
  assert.deepStrictEqual(charges, [2, 2])
  assert.deepStrictEqual(
    jobs.map(job => job.options.jobId),
    ['translate:form_1:en:missing', 'translate:form_1:de:missing']
  )
  assert.ok(jobs.every(job => job.data.missingOnly === true))

  // A manual edit between enqueue and execution is excluded when the worker reads the form.
  form.translations.get('de').fruit.title = ['Obst']
  await worker.process(jobs[0] as any)
  await worker.process(jobs[1] as any)
  assert.deepStrictEqual([...new Set(used)], ['translations'])
  assert.deepStrictEqual(requests, [
    { fruit: { title: 'Fruit' } },
    { fruit: { choices: { a: 'Apple' } } }
  ])
  assert.deepStrictEqual(
    writes.map(({ language, changes }) => [
      language,
      changes.map(({ path, expected }) => [path, expected])
    ]),
    [
      [
        'en',
        [
          [['fruit', 'title'], blank],
          [['fruit', '_source', 'title'], 'Old title']
        ]
      ],
      [
        'de',
        [
          [['fruit', 'choices', 'a'], ' '],
          [['fruit', '_source', 'choices', 'a'], undefined]
        ]
      ]
    ]
  )

  form.translations.set('en', { fruit: filled }).set('de', { fruit: filled })
  assert.strictEqual(await translate(), false)
  assert.deepStrictEqual(charges, [2, 2])
  assert.strictEqual(jobs.length, 2)

  assert.strictEqual(await translate('fr'), true)
  assert.strictEqual(jobs[2].data.missingOnly, false)
  assert.strictEqual(jobs[2].options.jobId, 'translate:form_1:fr')
  await assert.rejects(translate('es'), /translated into es/)
  await assert.rejects(translate('it'), /translated into it/)
}

function testOnlyRequestedStringsAreTakenFromTheReply() {
  const requested = { fruit: { title: 'Fruit', choices: { a: 'Apple' } } }

  assert.deepStrictEqual(
    getReturnedTranslations(requested, {
      fruit: { title: 'Fruit (fr)', description: 'Extra', choices: { a: 'Pomme', z: 'Extra' } },
      other: { title: 'Extra' }
    }),
    [
      { id: 'fruit', key: 'title', value: 'Fruit (fr)', source: 'Fruit' },
      { id: 'fruit', key: 'choices', itemId: 'a', value: 'Pomme', source: 'Apple' }
    ]
  )
  assert.deepStrictEqual(
    getReturnedTranslations(requested, { fruit: { title: ' ', choices: 'x' } }),
    []
  )
  assert.deepStrictEqual(getReturnedTranslations(requested, 'not json'), [])
}

function testStringsAreWrittenOnePathEachWithTheirSource() {
  const strings = [
    { id: 'fruit', key: 'title', value: ['Fruit (fr)'], source: 'Fruit' },
    { id: 'fruit', key: 'choices', itemId: 'a', value: 'Pomme', source: 'Apple' }
  ]

  assert.deepStrictEqual(
    getTranslationChanges({ fruit: { title: ['Old'], choices: { b: 'Banane' } } }, strings),
    [
      { path: ['fruit', 'title'], value: ['Fruit (fr)'] },
      { path: ['fruit', '_source', 'title'], value: 'Fruit' },
      { path: ['fruit', 'choices', 'a'], value: 'Pomme' },
      { path: ['fruit', '_source', 'choices', 'a'], value: 'Apple' }
    ]
  )
  // MongoDB can't write through null, so a cleared entry or list is replaced whole
  assert.deepStrictEqual(getTranslationChanges({ fruit: null }, strings), [
    {
      path: ['fruit'],
      value: {
        title: ['Fruit (fr)'],
        choices: { a: 'Pomme' },
        _source: { title: 'Fruit', choices: { a: 'Apple' } }
      }
    }
  ])
  assert.deepStrictEqual(
    getTranslationChanges({ fruit: { choices: null, _source: { choices: 'x' } } }, strings),
    [
      { path: ['fruit', 'title'], value: ['Fruit (fr)'] },
      { path: ['fruit', '_source', 'title'], value: 'Fruit' },
      { path: ['fruit', 'choices'], value: { a: 'Pomme' } },
      { path: ['fruit', '_source', 'choices'], value: { a: 'Apple' } }
    ]
  )
  // Clearing writes null and keeps the recorded source
  assert.deepStrictEqual(
    getTranslationChanges({}, [{ id: 'fruit', key: 'title', value: null, source: 'Fruit' }]),
    [{ path: ['fruit', 'title'], value: null }]
  )
  // Ids that can't be a MongoDB path segment are never written
  assert.deepStrictEqual(
    getTranslationChanges({}, [
      { id: 'a.b', key: 'title', value: 'x', source: 'y' },
      { id: 'fruit', key: 'choices', itemId: '$x', value: 'x', source: 'y' }
    ]),
    []
  )
}

function testStoredValues() {
  // Rich text is stored parsed, like a field's title, and sanitized
  const title = toStoredTranslation('title', '<b>Fruit</b> (fr)<img src=x onerror=alert(1)>')
  assert.ok(Array.isArray(title))
  assert.ok(!JSON.stringify(title).includes('onerror'))
  assert.strictEqual(toStoredTranslation('buttonText', '  Continuer '), 'Continuer')
  assert.strictEqual(toStoredTranslation('buttonText', '   '), null)
  assert.strictEqual(toStoredTranslation('title', ''), null)
  assert.strictEqual(toStoredTranslation('title', undefined), null)
}

function testLongFormsAreSentInParts() {
  const pending: Record<string, any> = {
    a: { title: 'A', choices: { x: '1', y: '2' } },
    b: { title: 'B' },
    c: { title: 'C', description: 'D' },
    d: { choices: { x: '1', y: '2', z: '3', w: '4' } }
  }

  assert.deepStrictEqual(
    chunkTranslations(pending, 4).map(chunk => Object.keys(chunk)),
    [['a', 'b'], ['c'], ['d']]
  )
  assert.deepStrictEqual(chunkTranslations({}), [])
}

async function testHandTranslationsAreSavedWithTheirSource() {
  const updates: Record<string, any>[] = []
  const resolver = new FormTranslationsResolver(
    {
      saveTranslations: FormService.prototype.saveTranslations,
      get forms() {
        return formWrites(this)
      },
      update: async (_: string, u: Record<string, any>) => {
        updates.push(u)
        return true
      }
    } as any,
    null
  )
  const form: any = {
    id: 'form_1',
    settings: {
      languages: ['fr'],
      closedFormTitle: 'Closed',
      enableSubmitButtonText: true,
      submitButtonText: '  Send  '
    },
    fields: [{ ...fruit, title: ['Published'] }],
    // The editor translates the builder's latest version. The guard passes a plain object, so
    // there's no `drafts` getter.
    _drafts: JSON.stringify([fruit]),
    translations: new Map([['fr', { fruit: { title: ['Ancien'], _source: { title: 'Fruit' } } }]])
  }

  const submitLabel = { fieldId: '@form', key: 'submitButtonText', value: 'Envoyer' }
  await resolver.updateFormTranslations(form, {
    formId: 'form_1',
    language: 'fr',
    translations: [
      { fieldId: 'fruit', key: 'title', value: '<p>Fruit <b>(fr)</b></p>' },
      { fieldId: 'fruit', key: 'choices', itemId: 'a', value: ' Pomme ' },
      { fieldId: '@form', key: 'closedFormTitle', value: 'Fermé' },
      submitLabel
    ]
  })

  assert.strictEqual(updates.length, 1)
  assert.ok(Array.isArray(updates[0]['translations.fr.fruit.title']))
  assert.deepStrictEqual(
    {
      ...updates[0],
      'translations.fr.fruit.title': undefined
    },
    {
      'translations.fr.fruit.title': undefined,
      'translations.fr.fruit._source.title': 'Fruit',
      'translations.fr.fruit.choices.a': 'Pomme',
      'translations.fr.fruit._source.choices.a': 'Apple',
      'translations.fr.@form.closedFormTitle': 'Fermé',
      'translations.fr.@form._source.closedFormTitle': 'Closed',
      'translations.fr.@form.submitButtonText': 'Envoyer',
      'translations.fr.@form._source.submitButtonText': 'Send'
    }
  )

  // Clearing a translation
  await resolver.updateFormTranslations(form, {
    formId: 'form_1',
    language: 'fr',
    translations: [{ fieldId: 'fruit', key: 'choices', itemId: 'a', value: '' }]
  })
  assert.deepStrictEqual(updates[1], { 'translations.fr.fruit.choices.a': null })

  // Text the form doesn't have, a list key without its item, or a language the form isn't in
  for (const [language, translation] of [
    ['fr', { fieldId: 'fruit', key: 'description', value: 'x' }],
    ['fr', { fieldId: 'fruit', key: 'choices', value: 'x' }],
    ['fr', { fieldId: 'fruit', key: 'title', itemId: 'a', value: 'x' }],
    ['fr', { fieldId: 'missing', key: 'title', value: 'x' }],
    ['fr', { fieldId: 'fruit', key: '__proto__', value: 'x' }],
    ['de', { fieldId: 'fruit', key: 'title', value: 'x' }]
  ] as const) {
    await assert.rejects(
      resolver.updateFormTranslations(form, {
        formId: 'form_1',
        language,
        translations: [translation as any]
      })
    )
  }

  for (const settings of [
    { ...form.settings, enableSubmitButtonText: false },
    { ...form.settings, enableSubmitButtonText: undefined },
    { ...form.settings, submitButtonText: '  ' }
  ]) {
    await assert.rejects(
      resolver.updateFormTranslations(
        { ...form, settings },
        { formId: 'form_1', language: 'fr', translations: [submitLabel] }
      ),
      /no text @form.submitButtonText to translate/
    )
  }
  assert.strictEqual(updates.length, 2)
}

async function testPlaceholderTranslationLimit() {
  const form: any = {
    teamId: 'team',
    settings: { languages: ['fr'] },
    fields: [{ id: 'q', kind: FieldKindEnum.SHORT_TEXT, properties: { placeholder: 'Name' } }]
  }
  const atLimit = 'a'.repeat(MAX_PLACEHOLDER_LENGTH)
  const tooLong = atLimit + 'b'
  const prefix = 'c'.repeat(MAX_PLACEHOLDER_LENGTH - 1)
  const models = modelService(
    fakeModel({
      text: () => JSON.stringify({ q: { placeholder: tooLong } }),
      stream: () => [[JSON.stringify({ index: 0, value: prefix + '😀' }), 'stop']]
    })
  )
  const saved: string[] = []
  const service = new FormService(
    {
      findById: async () => form,
      update: async (_, { translations }) => {
        saved.push(translations[0].value)
        return true
      },
      writeTranslations: async (_, _language, changes) => {
        saved.push(changes[0].value)
        return { acknowledged: true, matchedCount: 1 }
      }
    } as any,
    null,
    null,
    { throttler: async () => undefined } as any,
    models,
    null
  )
  const resolver = new FormTranslationsResolver(service, models)
  const data = { formId: 'form', language: 'fr' }
  const save = (value: string) =>
    resolver.updateFormTranslations(form, {
      ...data,
      translations: [{ fieldId: 'q', key: 'placeholder', value }]
    })
  await save(atLimit)
  await assert.rejects(save(tooLong), /q\.placeholder is too long/)
  assert.deepStrictEqual(saved, [atLimit])

  await new TranslateFormQueue(service, models).process({ data } as any)
  assert.deepStrictEqual(saved, [atLimit, atLimit])

  const stream = service.streamMissingTranslations('form', 'user', new AbortController().signal)
  assert.strictEqual((await stream.next()).value.value, prefix)
  assert.strictEqual((await stream.next()).done, true)
  assert.deepStrictEqual(saved, [atLimit, atLimit, prefix])
}

// The job writes each string only while what it read is still there, so a translation saved
// while it waited for its reply is kept
function testJobWritesAreConditionalOnWhatItRead() {
  const strings = [
    { id: 'fruit', key: 'title', value: ['Fruit (fr)'], source: 'Fruit' },
    { id: 'fruit', key: 'choices', itemId: 'a', value: 'Pomme', source: 'Apple' }
  ]

  const writes = getConditionalTranslationWrites(
    { fruit: { title: ['Vieux'], _source: { title: 'Old' } } },
    strings
  )
  const choice = [
    { path: ['fruit', 'choices', 'a'], value: 'Pomme', expected: undefined },
    { path: ['fruit', '_source', 'choices', 'a'], value: 'Apple', expected: undefined }
  ]
  assert.deepStrictEqual(writes, [
    [
      { path: ['fruit', 'title'], value: ['Fruit (fr)'], expected: ['Vieux'] },
      { path: ['fruit', '_source', 'title'], value: 'Fruit', expected: 'Old' }
    ],
    choice
  ])
  assert.deepStrictEqual(getConditionalTranslationWrites({ fruit: null }, strings), [
    [
      {
        path: ['fruit'],
        value: { title: ['Fruit (fr)'], _source: { title: 'Fruit' } },
        expected: null
      }
    ],
    choice
  ])
  assert.deepStrictEqual(getConditionalTranslationWrites(undefined, []), [])
}

// A closed form shows only its closed message, so it sends only that message's translations
function testClosedFormsSendOnlyTheClosedMessage() {
  const settings = {
    sourceLanguage: 'de',
    languages: ['fr', 'de', 'es'],
    closedFormTitle: 'Closed',
    enableSubmitButtonText: true,
    submitButtonText: 'Send'
  }

  assert.deepStrictEqual(
    getClosedFormTranslations(
      {
        fr: {
          q1: { title: ['Question'] },
          '@form': { closedFormTitle: 'Fermé', submitButtonText: 'Envoyer' }
        },
        de: { '@form': { closedFormTitle: 'Geschlossen' } },
        es: null
      },
      settings
    ),
    { fr: { '@form': { closedFormTitle: 'Fermé' } } }
  )
  assert.deepStrictEqual(getClosedFormTranslations(undefined, settings), {})
}

// Translations are written against drafts, so the public form gets only those of the
// published text as it is now
function testThePublicFormGetsOnlyTranslationsOfPublishedText() {
  const published: FormField[] = [
    { ...fruit, properties: { ...fruit.properties, buttonText: 'Next' } }
  ]
  const translations = {
    fr: {
      fruit: {
        title: ['Fruit (fr)'],
        // Translated from a draft title that isn't published yet
        description: ['Brouillon'],
        buttonText: 'Suivant',
        choices: { a: 'Pomme', b: 'Banane', gone: 'Supprimé' },
        _source: {
          title: 'Fruit',
          description: 'Draft only',
          buttonText: 'Next',
          choices: { a: 'Apple', b: 'Plantain', gone: 'Gone' }
        }
      },
      // A question only in the drafts
      draft: { title: ['Brouillon'], _source: { title: 'Draft question' } },
      '@form': {
        // Saved before sources were recorded
        closedFormTitle: 'Fermé',
        submitButtonText: 'Obtenir mon devis',
        _source: { submitButtonText: 'Get my estimate' }
      }
    },
    // Not one of the form's languages any more
    de: { fruit: { title: ['Obst'] } }
  }

  assert.deepStrictEqual(
    getPublicTranslations(translations, published, {
      languages: ['fr'],
      closedFormTitle: 'Closed',
      enableSubmitButtonText: true,
      submitButtonText: 'Get my estimate'
    }),
    {
      fr: {
        fruit: { title: ['Fruit (fr)'], buttonText: 'Suivant', choices: { a: 'Pomme' } },
        '@form': { closedFormTitle: 'Fermé', submitButtonText: 'Obtenir mon devis' }
      }
    }
  )
  // A label translated from text that has since changed isn't sent
  assert.deepStrictEqual(
    getPublicTranslations(translations, published, {
      languages: ['fr'],
      enableSubmitButtonText: true,
      submitButtonText: 'Get my quote'
    }).fr['@form'],
    undefined
  )
  assert.deepStrictEqual(getPublicTranslations(undefined, published, { languages: ['fr'] }), {})
}

// A value cleared to null by earlier code is turned into an object first, only while it's still
// null, so two saves at once keep each other's strings
async function testSavesIntoAClearedEntryKeepOtherStrings() {
  const calls: Array<{ updates: Record<string, any>; conditions?: Record<string, any> }> = []
  const resolver = new FormTranslationsResolver(
    {
      saveTranslations: FormService.prototype.saveTranslations,
      get forms() {
        return formWrites(this)
      },
      update: async (_: string, updates: Record<string, any>, conditions?: Record<string, any>) => {
        calls.push({ updates, conditions })
        return true
      }
    } as any,
    null
  )
  const form: any = {
    id: 'form_1',
    settings: { languages: ['fr'] },
    fields: [fruit],
    translations: { fr: { fruit: null } }
  }

  await resolver.updateFormTranslations(form, {
    formId: 'form_1',
    language: 'fr',
    translations: [{ fieldId: 'fruit', key: 'choices', itemId: 'a', value: 'Pomme' }]
  })

  assert.deepStrictEqual(calls, [
    {
      updates: { 'translations.fr.fruit': {} },
      conditions: { $expr: { $and: [{ $eq: ['$translations.fr.fruit', { $literal: null }] }] } }
    },
    {
      updates: {
        'translations.fr.fruit.choices.a': 'Pomme',
        'translations.fr.fruit._source.choices.a': 'Apple'
      },
      conditions: undefined
    }
  ])
  assert.deepStrictEqual(
    getTranslationPathResets({ fruit: { choices: null, _source: 'x' } }, [
      { id: 'fruit', key: 'choices', itemId: 'a', value: 'Pomme', source: 'Apple' }
    ]),
    [
      { path: ['fruit', 'choices'], value: null },
      { path: ['fruit', '_source'], value: 'x' }
    ]
  )
  assert.deepStrictEqual(
    getTranslationPathResets({ fruit: { title: null } }, [
      { id: 'fruit', key: 'title', value: 'x', source: 'Fruit' }
    ]),
    []
  )
}

async function testPublicFormsIncludeSourceAndTargetLanguages() {
  for (const availability of [
    { active: true },
    { active: false },
    { active: true, enableExpirationDate: true, closedAt: 1 }
  ]) {
    for (const [sourceLanguage, languages] of [
      [undefined, ['en']],
      [undefined, ['fr']],
      ['ja', ['en', 'fr']],
      ['ja', ['ja', 'fr']]
    ] as const) {
      // A default language saved before the option was removed isn't sent to respondents
      const settings = {
        locale: 'en',
        sourceLanguage,
        languages,
        defaultLanguage: 'fr',
        ...availability
      }
      const service = new FormService(
        { findById: async () => ({ settings, fields: [], toObject: () => ({}) }) } as any,
        { findById: async () => ({}) } as any,
        null,
        null,
        null,
        null
      )
      const form = await service.findPublicForm('form_1')
      assert.strictEqual('defaultLanguage' in form.settings, false)
      assert.strictEqual(form.settings.sourceLanguage, sourceLanguage)
      const targets = languages.filter(lang => lang !== (sourceLanguage || 'en'))
      assert.deepStrictEqual(form.settings.languages, targets)
      assert.strictEqual(form.settings.locale, 'en')
      assert.strictEqual(
        form.settings.active,
        availability.active && !availability.enableExpirationDate
      )
    }
  }
}

async function run() {
  await testPublicFormsIncludeSourceAndTargetLanguages()
  testSourceIncludesQuestionsInsideGroups()
  testChoicesAreSentWithoutATitle()
  testSpanishIsATranslationLanguage()
  testRendererLanguagesAreTranslationLanguages()
  testBothEnglishesAreSeparateLanguages()
  testOnlyTranslationsOfChangedTextAreCleared()
  testOnlyMissingAndOutdatedStringsAreTranslated()
  testMissingStatusForRichAndPlainText()
  await testTranslateFormQueuesOnlyMissingLanguagesAndCells()
  testOnlyRequestedStringsAreTakenFromTheReply()
  testStringsAreWrittenOnePathEachWithTheirSource()
  testStoredValues()
  testLongFormsAreSentInParts()
  await testHandTranslationsAreSavedWithTheirSource()
  await testPlaceholderTranslationLimit()
  testClosedFormsSendOnlyTheClosedMessage()
  testJobWritesAreConditionalOnWhatItRead()
  testThePublicFormGetsOnlyTranslationsOfPublishedText()
  await testSavesIntoAClearedEntryKeepOtherStrings()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
