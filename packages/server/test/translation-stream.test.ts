import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'
import { Completions } from 'openai/resources/chat/completions'

import { FormService } from '../src/service/form.service'

const environments = require('@environments')
const draft = {
  id: 'q',
  kind: FieldKindEnum.MULTIPLE_CHOICE,
  title: ['Fruit'],
  properties: {
    choices: [
      { id: 'a', label: 'Apple' },
      { id: 'b', label: 'Pear' }
    ]
  }
}
const complete = { title: ['Manual'], choices: { a: 'Manual A', b: 'Manual B' } }

function fixture() {
  const form = {
    teamId: 'team',
    fields: [],
    _drafts: JSON.stringify([draft]),
    settings: { locale: 'fr', sourceLanguage: 'en', languages: ['en', 'fr', 'FR', 'de', 'it'] },
    translations: new Map<string, any>([
      ['de', { q: complete }],
      ['fr', { q: { title: '<br>', choices: { b: 'Keep' }, _source: { choices: { b: 'Old' } } } }],
      ['it', { q: { ...complete, choices: { b: 'Keep' } } }]
    ])
  }
  const writes: any[] = []
  const charges: any[] = []
  const model = {
    findById: async () => form,
    writeTranslations: async (_id, language, changes) => {
      writes.push({ language, changes })
      return { acknowledged: true, matchedCount: 1 }
    }
  }
  const service = new FormService(model as any, null, null, {
    throttler: async (...args) => charges.push(args)
  } as any)
  const abort = new AbortController()
  const start = () => service.streamMissingTranslations('form', 'user', abort.signal)
  return { form, model, charges, writes, service, abort, start }
}

function delta(content: string, finish_reason: string | null = null) {
  return { choices: [{ delta: { content }, finish_reason }] }
}

async function testIncrementalMatchedWrites() {
  const { start, abort, writes, model, charges } = fixture()
  const requests = []
  let readingSecond = false
  Completions.prototype.create = (async (body, options) => {
    assert.strictEqual(body.stream, true)
    assert.strictEqual(options.signal, abort.signal)
    const cells = JSON.parse(body.messages[1].content)
    requests.push(cells)
    if (requests.length === 1) {
      return (async function* () {
        yield delta('{"index":0,"val')
        yield delta('ue":"<b>Fruit</b>"}\r\n{"ind')
        readingSecond = true
        yield delta('ex":1,"value":"Pomme"}', 'stop')
      })()
    }
    return [delta('{"index":0,"value":" Mela "}\n', 'stop')]
  }) as any

  const update = model.writeTranslations
  model.writeTranslations = async (id, language, changes) => {
    const result = await update(id, language, changes)
    // The first choice was filled manually while the request was in flight.
    return { ...result, matchedCount: writes.length === 2 ? 0 : 1 }
  }
  const stream = start()
  const first = await stream.next()
  assert.deepStrictEqual(first.value, {
    language: 'fr',
    fieldId: 'q',
    key: 'title',
    source: 'Fruit',
    value: '<b>Fruit</b>'
  })
  assert.strictEqual(readingSecond, false)
  assert.strictEqual(writes.length, 1)
  assert.equal(writes[0].language, 'fr')
  assert.ok(Array.isArray(writes[0].changes[0].value))
  assert.deepEqual(writes[0].changes[0].path, ['q', 'title'])
  assert.equal(writes[0].changes[0].expected, '<br>')
  assert.deepStrictEqual((await stream.next()).value, {
    language: 'it',
    fieldId: 'q',
    key: 'choices',
    itemId: 'a',
    source: 'Apple',
    value: 'Mela'
  })
  assert.strictEqual((await stream.next()).done, true)
  assert.deepStrictEqual(
    requests.map(batch => batch.map(cell => cell.source)),
    [['Fruit', 'Apple'], ['Apple']]
  )
  assert.deepStrictEqual(charges, [
    ['translate:user:user', 50, '1h', 2],
    ['translate:team:team', 50, '1h', 2]
  ])
}

async function testPartialFailureAndRetry() {
  const { start, form, writes } = fixture()
  form.settings.languages = ['fr']
  Completions.prototype.create = (async () => [
    delta('{"index":1,"value":"Pomme"}\n'),
    delta('', 'length')
  ]) as any
  const stream = start()
  assert.strictEqual((await stream.next()).value.value, 'Pomme')
  await assert.rejects(stream.next(), /incomplete/)
  assert.strictEqual(writes.length, 1)
  form.translations.get('fr').q.choices.a = 'Pomme'
  Completions.prototype.create = (async body => {
    assert.deepStrictEqual(JSON.parse(body.messages[1].content), [
      { index: 0, key: 'title', source: 'Fruit' }
    ])
    return [delta('{"index":0,"value":"Fruit"}', 'stop')]
  }) as any
  const retry = start()
  assert.strictEqual((await retry.next()).value.value, 'Fruit')
  assert.strictEqual((await retry.next()).done, true)
}

async function testInvalidReplies() {
  for (const content of [
    '',
    'malformed',
    '{"index":2,"value":"Extra"}',
    '{"index":"0","value":"Wrong index type"}',
    '{"index":0,"value":"<br>"}',
    '{"index":0,"value":false}'
  ]) {
    const { start, writes } = fixture()
    Completions.prototype.create = (async () => [delta(content, 'stop')]) as any
    await assert.rejects(start().next())
    assert.strictEqual(writes.length, 0)
  }
  const { start, writes } = fixture()
  Completions.prototype.create = (async () => [
    delta('{"index":1,"value":"Pomme"}\n{"index":1,"value":"Duplicate"}', 'stop')
  ]) as any
  const stream = start()
  await stream.next()
  await assert.rejects(stream.next(), /Invalid translation record/)
  assert.strictEqual(writes.length, 1)
}

async function testAbortAndBudget() {
  const { start, abort, writes, service, form, charges } = fixture()
  let requests = 0
  Completions.prototype.create = (async (_, options) => {
    requests++
    return (async function* () {
      yield delta('{"index":0,"value":"Fruit"}\n')
      assert.strictEqual(options.signal.aborted, true)
      yield delta('{"index":1,"value":"Pomme"}', 'stop')
    })()
  }) as any
  const stream = start()
  await stream.next()
  abort.abort()
  await assert.rejects(stream.next(), { name: 'AbortError' })
  assert.strictEqual(writes.length, 1)
  const signal = new AbortController().signal
  service.reserveTranslations = async () => {
    throw new Error('Rate limited')
  }
  await assert.rejects(
    service.streamMissingTranslations('form', 'user', signal).next(),
    /Rate limited/
  )
  form.settings.languages = ['de']
  assert.strictEqual(
    (await service.streamMissingTranslations('form', 'user', signal).next()).done,
    true
  )
  assert.strictEqual(requests, 1)
  assert.strictEqual(charges.length, 2)
}

async function run() {
  const original = Completions.prototype.create
  const apiKey = environments.OPENAI_API_KEY
  try {
    environments.OPENAI_API_KEY = 'unit-test'
    await testIncrementalMatchedWrites()
    await testPartialFailureAndRetry()
    await testInvalidReplies()
    await testAbortAndBudget()
  } finally {
    Completions.prototype.create = original
    environments.OPENAI_API_KEY = apiKey
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
