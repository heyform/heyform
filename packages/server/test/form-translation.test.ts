import { FieldKindEnum, FormField } from '@heyform-inc/shared-types-enums'
import assert from 'assert'
import { Completions } from 'openai/resources/chat/completions'

import { FormSettingResolver } from '../src/resolver/form/form-setting.resolver'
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
  getTranslationPathResets,
  getTranslationWriteUpdates,
  hasFormTranslations,
  normalizeTranslationLanguages,
  toStoredTranslation
} from '../src/utils/translation'
import { getFormTranslationSource } from '@heyform-inc/answer-utils'

import { TranslateFormQueue, chunkTranslations } from '../src/queue/translate-form.queue'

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
  assert.deepStrictEqual(normalizeTranslationLanguages(['id', 'cs', 'tr']), ['id', 'cs', 'tr'])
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
    { 'translations.fr.choice.choices.a': null, 'translations.fr.nested.title': null }
  )
  // A question whose text was all removed loses its translation too
  assert.deepStrictEqual(
    getOutdatedTranslationUpdates(
      [kept],
      [{ id: 'kept', kind: FieldKindEnum.SHORT_TEXT }],
      translations
    ),
    { 'translations.fr.kept.title': null, 'translations.de.kept.title': null }
  )
  assert.deepStrictEqual(getOutdatedTranslationUpdates([kept], [kept], translations), {})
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
    { 'translations.fr.nested.title': null }
  )
  // A cleared entry has nothing to clear
  assert.deepStrictEqual(
    getOutdatedTranslationUpdates([kept], [], { fr: { kept: null } as any }),
    {}
  )
  assert.deepStrictEqual(getOutdatedTranslationUpdates([kept], [], undefined), {})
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
  const environments = require('@environments')
  const originalKey = environments.OPENAI_API_KEY
  const complete = Completions.prototype.create
  const jobs: Array<{ data: any; options: any }> = []
  const charges: number[] = []
  const writes: Array<{ updates: any; conditions: any }> = []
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
  const service = new FormService(
    { findById: async () => form } as any,
    null,
    { add: async (data, options) => jobs.push({ data, options }) } as any,
    { throttler: async (_key, _limit, _ttl, amount) => charges.push(amount) } as any
  )
  const resolver = new FormTranslationsResolver(service)
  const worker = new TranslateFormQueue(service)
  const translate = (language?: string) =>
    resolver.translateForm(
      form,
      { id: 'user_1' } as any,
      language ? { formId: 'form_1', language } : { formId: 'form_1' }
    )
  try {
    environments.OPENAI_API_KEY = 'test'
    Completions.prototype.create = (async body => {
      requests.push(JSON.parse(body.messages[1].content))
      return {
        choices: [
          { message: { content: JSON.stringify({ fruit: { ...filled, title: 'Translated' } }) } }
        ]
      }
    }) as any
    service.update = async (_, updates, conditions) => {
      writes.push({ updates, conditions })
      return true
    }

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
    assert.deepStrictEqual(requests, [
      { fruit: { title: 'Fruit' } },
      { fruit: { choices: { a: 'Apple' } } }
    ])
    assert.deepStrictEqual(
      writes.map(write => Object.keys(write.updates)),
      [
        ['translations.en.fruit.title', 'translations.en.fruit._source.title'],
        ['translations.de.fruit.choices.a', 'translations.de.fruit._source.choices.a']
      ]
    )
    assert.deepStrictEqual(writes[0].conditions, {
      $expr: {
        $and: [
          { $eq: ['$translations.en.fruit.title', { $literal: blank }] },
          { $eq: ['$translations.en.fruit._source.title', { $literal: 'Old title' }] }
        ]
      }
    })
    assert.deepStrictEqual(writes[1].conditions, {
      'translations.de.fruit._source.choices.a': { $exists: false },
      $expr: { $and: [{ $eq: ['$translations.de.fruit.choices.a', { $literal: ' ' }] }] }
    })

    form.translations.set('en', { fruit: filled }).set('de', { fruit: filled })
    assert.strictEqual(await translate(), false)
    assert.deepStrictEqual(charges, [2, 2])
    assert.strictEqual(jobs.length, 2)

    assert.strictEqual(await translate('fr'), true)
    assert.strictEqual(jobs[2].data.missingOnly, false)
    assert.strictEqual(jobs[2].options.jobId, 'translate:form_1:fr')
    await assert.rejects(translate('es'), /translated into es/)
    await assert.rejects(translate('it'), /translated into it/)
  } finally {
    Completions.prototype.create = complete
    environments.OPENAI_API_KEY = originalKey
  }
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
    getTranslationWriteUpdates(
      'fr',
      { fruit: { title: ['Old'], choices: { b: 'Banane' } } },
      strings
    ),
    {
      'translations.fr.fruit.title': ['Fruit (fr)'],
      'translations.fr.fruit._source.title': 'Fruit',
      'translations.fr.fruit.choices.a': 'Pomme',
      'translations.fr.fruit._source.choices.a': 'Apple'
    }
  )
  // MongoDB can't write through null, so a cleared entry or list is replaced whole
  assert.deepStrictEqual(getTranslationWriteUpdates('fr', { fruit: null }, strings), {
    'translations.fr.fruit': {
      title: ['Fruit (fr)'],
      choices: { a: 'Pomme' },
      _source: { title: 'Fruit', choices: { a: 'Apple' } }
    }
  })
  assert.deepStrictEqual(
    getTranslationWriteUpdates(
      'fr',
      { fruit: { choices: null, _source: { choices: 'x' } } },
      strings
    ),
    {
      'translations.fr.fruit.title': ['Fruit (fr)'],
      'translations.fr.fruit._source.title': 'Fruit',
      'translations.fr.fruit.choices': { a: 'Pomme' },
      'translations.fr.fruit._source.choices': { a: 'Apple' }
    }
  )
  // Clearing writes null and keeps the recorded source
  assert.deepStrictEqual(
    getTranslationWriteUpdates('fr', {}, [
      { id: 'fruit', key: 'title', value: null, source: 'Fruit' }
    ]),
    { 'translations.fr.fruit.title': null }
  )
  // Ids that can't be a MongoDB path segment are never written
  assert.deepStrictEqual(
    getTranslationWriteUpdates('fr', {}, [
      { id: 'a.b', key: 'title', value: 'x', source: 'y' },
      { id: 'fruit', key: 'choices', itemId: '$x', value: 'x', source: 'y' }
    ]),
    {}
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
  const resolver = new FormTranslationsResolver({
    update: async (_: string, u: Record<string, any>) => {
      updates.push(u)
      return true
    }
  } as any)
  const form: any = {
    id: 'form_1',
    settings: { languages: ['fr'], closedFormTitle: 'Closed' },
    fields: [{ ...fruit, title: ['Published'] }],
    // The editor translates the builder's latest version. The guard passes a plain object, so
    // there's no `drafts` getter.
    _drafts: JSON.stringify([fruit]),
    translations: new Map([['fr', { fruit: { title: ['Ancien'], _source: { title: 'Fruit' } } }]])
  }

  await resolver.updateFormTranslations(form, {
    formId: 'form_1',
    language: 'fr',
    translations: [
      { fieldId: 'fruit', key: 'title', value: '<p>Fruit <b>(fr)</b></p>' },
      { fieldId: 'fruit', key: 'choices', itemId: 'a', value: ' Pomme ' },
      { fieldId: '@form', key: 'closedFormTitle', value: 'Fermé' }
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
      'translations.fr.@form._source.closedFormTitle': 'Closed'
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
  assert.strictEqual(updates.length, 2)
}

// The job writes each string only while what it read is still there, so a translation saved
// while it waited for its reply is kept
function testJobWritesAreConditionalOnWhatItRead() {
  const strings = [
    { id: 'fruit', key: 'title', value: ['Fruit (fr)'], source: 'Fruit' },
    { id: 'fruit', key: 'choices', itemId: 'a', value: 'Pomme', source: 'Apple' }
  ]

  assert.deepStrictEqual(
    getConditionalTranslationWrites(
      'fr',
      { fruit: { title: ['Vieux'], _source: { title: 'Old' } } },
      strings
    ),
    [
      {
        updates: {
          'translations.fr.fruit.title': ['Fruit (fr)'],
          'translations.fr.fruit._source.title': 'Fruit'
        },
        conditions: {
          $expr: {
            $and: [
              { $eq: ['$translations.fr.fruit.title', { $literal: ['Vieux'] }] },
              { $eq: ['$translations.fr.fruit._source.title', { $literal: 'Old' }] }
            ]
          }
        }
      },
      {
        updates: {
          'translations.fr.fruit.choices.a': 'Pomme',
          'translations.fr.fruit._source.choices.a': 'Apple'
        },
        conditions: {
          'translations.fr.fruit.choices.a': { $exists: false },
          'translations.fr.fruit._source.choices.a': { $exists: false }
        }
      }
    ]
  )

  // A cleared entry is replaced by the first string; the next builds on it instead of
  // replacing it again
  const writes = getConditionalTranslationWrites('fr', { fruit: null }, strings)

  assert.deepStrictEqual(writes[0], {
    updates: {
      'translations.fr.fruit': { title: ['Fruit (fr)'], _source: { title: 'Fruit' } }
    },
    conditions: { $expr: { $and: [{ $eq: ['$translations.fr.fruit', { $literal: null }] }] } }
  })
  assert.deepStrictEqual(writes[1].conditions, {
    'translations.fr.fruit.choices.a': { $exists: false },
    'translations.fr.fruit._source.choices.a': { $exists: false }
  })
  assert.deepStrictEqual(getConditionalTranslationWrites('fr', undefined, []), [])
}

// A closed form shows only its closed message, so it sends only that message's translations
function testClosedFormsSendOnlyTheClosedMessage() {
  const settings = {
    sourceLanguage: 'de',
    languages: ['fr', 'de', 'es'],
    closedFormTitle: 'Closed'
  }

  assert.deepStrictEqual(
    getClosedFormTranslations(
      {
        fr: { q1: { title: ['Question'] }, '@form': { closedFormTitle: 'Fermé' } },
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
      // Saved before sources were recorded
      '@form': { closedFormTitle: 'Fermé' }
    },
    // Not one of the form's languages any more
    de: { fruit: { title: ['Obst'] } }
  }

  assert.deepStrictEqual(
    getPublicTranslations(translations, published, {
      languages: ['fr'],
      closedFormTitle: 'Closed'
    }),
    {
      fr: {
        fruit: { title: ['Fruit (fr)'], buttonText: 'Suivant', choices: { a: 'Pomme' } },
        '@form': { closedFormTitle: 'Fermé' }
      }
    }
  )
  assert.deepStrictEqual(getPublicTranslations(undefined, published, { languages: ['fr'] }), {})
}

// A value cleared to null by earlier code is turned into an object first, only while it's still
// null, so two saves at once keep each other's strings
async function testSavesIntoAClearedEntryKeepOtherStrings() {
  const calls: Array<{ updates: Record<string, any>; conditions?: Record<string, any> }> = []
  const resolver = new FormTranslationsResolver({
    update: async (_: string, updates: Record<string, any>, conditions?: Record<string, any>) => {
      calls.push({ updates, conditions })
      return true
    }
  } as any)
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
      conditions: { 'translations.fr.fruit': null }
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
    getTranslationPathResets('fr', { fruit: { choices: null, _source: 'x' } }, [
      { id: 'fruit', key: 'choices', itemId: 'a', value: 'Pomme', source: 'Apple' }
    ]),
    [
      { path: 'translations.fr.fruit.choices', value: null },
      { path: 'translations.fr.fruit._source', value: 'x' }
    ]
  )
  assert.deepStrictEqual(
    getTranslationPathResets('fr', { fruit: { title: null } }, [
      { id: 'fruit', key: 'title', value: 'x', source: 'Fruit' }
    ]),
    []
  )
}

async function testPublicFormsIncludeDefaultLanguage() {
  for (const availability of [
    { active: true },
    { active: false },
    { active: true, enableExpirationDate: true, closedAt: 1 }
  ]) {
    for (const [sourceLanguage, defaultLanguage, languages, expected] of [
      [undefined, undefined, ['en'], 'en'],
      [undefined, 'original', ['fr'], 'en'],
      ['ja', 'en', ['en', 'fr'], 'en'],
      ['ja', undefined, ['ja', 'fr'], 'ja'],
      ['ja', 'fr', ['ja', 'fr'], 'fr']
    ] as const) {
      const settings = { locale: 'en', sourceLanguage, languages, defaultLanguage, ...availability }
      const service = new FormService(
        { findById: async () => ({ settings, fields: [], toObject: () => ({}) }) } as any,
        { findById: async () => ({}) } as any,
        null,
        null
      )
      const form = await service.findPublicForm('form_1')
      assert.strictEqual(new FormSettingResolver().defaultLanguage(form.settings), expected)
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
  await testPublicFormsIncludeDefaultLanguage()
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
