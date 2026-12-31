import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { checkDocuments } from './e2e/graphql-contract.e2e.test'
import { GraphqlReport, documentId, shape } from './e2e/helpers/graphql-report'
import { compare } from './e2e/scripts/compare-graphql'
import { buildSchema } from 'graphql'

const schema = buildSchema('type Query { user(id: ID!): User } type User { id: ID! name: String }')
const query = 'query user($id: ID!) { user(id: $id) { id name } }'
const id = documentId(query)
assert.equal(id, documentId(query.replace('id name', 'name  id')))
assert.notEqual(id, documentId(query.replace('id name', 'id')))
const documents = { USER: query, LEGACY: 'query old { old }' }
assert.deepEqual(checkDocuments(schema, [documents], ['Query.old']), {
  supported: { [id]: 'USER' },
  unsupported: ['Query.old']
})
assert.throws(() => checkDocuments(schema, [documents], []), /Cannot query field/)
assert.throws(
  () => checkDocuments(schema, [{ USER: query }], ['Query.old']),
  /stale unsupported root/
)
assert.throws(
  () => checkDocuments(schema, [{ USER: query.replace('id name', 'missing') }], []),
  /missing/
)
assert.throws(
  () => checkDocuments(schema, [{ USER: query.replace('ID!', 'String!') }], []),
  /String/
)

const answers = (answer: object) => shape({ submissions: { submissions: [{ answers: [answer] }] } })
assert.equal(answers({ value: 'a' }), answers({ properties: {}, value: 'b' }))
assert.notEqual(answers({ value: 'a' }), answers({ properties: { required: true }, value: 'a' }))
assert.notEqual(shape({ properties: {} }), shape({}))
assert.notEqual(shape([{ id: 1 }, { id: 2 }]), shape([{ id: 1 }, { id: null }]))
assert.notEqual(shape([1]), shape([1, 1]))

const directory = mkdtempSync(join(tmpdir(), 'heyform-graphql-'))
try {
  const path = join(directory, 'mongo.json')
  const report = new GraphqlReport()
  report.supported = { [id]: 'USER' }
  report.begin('users', 'read')
  report.record('user', query, 200, { data: { user: { id: 'private-id', name: 'private-name' } } })
  report.record('user', query, 400, { errors: [{ code: 'BAD_USER_INPUT' }] })
  report.save(path, 0)
  const raw = readFileSync(path, 'utf8')
  assert.ok(!raw.includes('private-'))
  assert.throws(() => compare(directory), /ENOENT/)
  for (const db of ['mysql', 'mariadb', 'postgres'])
    writeFileSync(join(directory, db + '.json'), raw)
  assert.deepEqual(compare(directory), [])
  const changed = JSON.parse(raw)
  changed.cases[0].requests[0].status = 500
  writeFileSync(path, JSON.stringify(changed))
  assert.equal(compare(directory).length, 3)
  changed.failed = 1
  writeFileSync(path, JSON.stringify(changed))
  assert.throws(() => compare(directory), /failed tests/)
} finally {
  rmSync(directory, { recursive: true, force: true })
}
