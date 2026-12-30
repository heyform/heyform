import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import { FormService } from '../src/service/form.service'
import { fakeModel, modelService } from './ai-model'

type Reply = Parameters<typeof fakeModel>[0]['stream']

const used: string[] = []
let reply: Reply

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
  const service = new FormService(
    model as any,
    null,
    null,
    {
      throttler: async (...args) => charges.push(args)
    } as any,
    modelService(fakeModel({ stream: call => reply(call) }), used),
    null
  )
  const abort = new AbortController()
  const start = () => service.streamMissingTranslations('form', 'user', abort.signal)
  return { form, model, charges, writes, service, abort, start }
}

async function testIncrementalMatchedWrites() {
  const { start, writes, model, charges } = fixture()
  const requests = []
  // Held back until the first translation has come through
  let sendRest: () => void
  const rest = new Promise<void>(resolve => (sendRest = resolve))
  reply = ({ prompt }) => {
    const cells = JSON.parse(prompt)
    requests.push(cells)
    if (requests.length === 1) {
      return (async function* () {
        yield ['``']
        yield ['`jsonl\r\n{"index":0,"val']
        yield ['ue":"<b>Fruit</b>"}\r\n{"ind']
        await rest
        yield ['ex":1,"value":"Pomme"}\n```', 'stop']
      })()
    }
    return [['{"index":0,"value":" Mela "}\n', 'stop']]
  }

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
  assert.strictEqual(writes.length, 1)
  sendRest()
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
  reply = () => [['{"index":1,"value":"Pomme"}\n'], ['', 'length']]
  const stream = start()
  assert.strictEqual((await stream.next()).value.value, 'Pomme')
  await assert.rejects(stream.next(), /incomplete/)
  assert.strictEqual(writes.length, 1)
  form.translations.get('fr').q.choices.a = 'Pomme'
  reply = ({ prompt }) => {
    assert.deepStrictEqual(JSON.parse(prompt), [{ index: 0, key: 'title', source: 'Fruit' }])
    return [['{"index":0,"value":"Fruit"}', 'stop']]
  }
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
    reply = () => [[content, 'stop']]
    await assert.rejects(start().next())
    assert.strictEqual(writes.length, 0)
  }
  const { start, writes } = fixture()
  reply = () => [['{"index":1,"value":"Pomme"}\n{"index":1,"value":"Duplicate"}', 'stop']]
  const stream = start()
  await stream.next()
  await assert.rejects(stream.next(), /Invalid translation record/)
  assert.strictEqual(writes.length, 1)
}

async function testAbortAndBudget() {
  const { start, abort, writes, service, form, charges } = fixture()
  let requests = 0
  reply = ({ signal }) => {
    requests++
    return (async function* () {
      yield ['{"index":0,"value":"Fruit"}\n']
      assert.strictEqual(signal.aborted, true)
      yield ['{"index":1,"value":"Pomme"}', 'stop']
    })()
  }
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
  await testIncrementalMatchedWrites()
  await testPartialFailureAndRetry()
  await testInvalidReplies()
  await testAbortAndBudget()
  assert.deepStrictEqual([...new Set(used)], ['translations'])
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
