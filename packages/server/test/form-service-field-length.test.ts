import assert from 'assert'

import { FormService } from '../src/service/form.service'

// Records the filter the query is built with
function createService() {
  const queries: Record<string, any>[] = []

  const formModel = {
    find: async (conditions: Record<string, any>) => {
      queries.push(conditions)
      return []
    }
  }

  const service = new FormService(formModel as any, {} as any, {} as any, {} as any)

  return { service, queries }
}

// The filter must not run server-side JavaScript ($where), and must keep matching
// forms whose field count is at most maxLength.
async function testFilterHasNoWhere() {
  const { service, queries } = createService()

  await service.findAllByFieldLength(5)
  await service.findAllByFieldLength()

  assert.strictEqual(queries.length, 2)

  for (const conditions of queries) {
    assert.strictEqual(conditions.$where, undefined)
    assert.ok(!JSON.stringify(conditions).includes('$where'))
  }
}

async function testFilterKeepsTheSameSemantics() {
  const { service, queries } = createService()

  await service.findAllByFieldLength(5)
  await service.findAllByFieldLength()

  assert.deepStrictEqual(queries[0], {
    $expr: { $lte: [{ $size: { $ifNull: ['$fields', []] } }, 5] }
  })
  // default maxLength stays 2
  assert.deepStrictEqual(queries[1].$expr.$lte[1], 2)
}

// A string smuggled in as maxLength is never interpolated into a query
async function testMaxLengthIsNotInterpolated() {
  const { service, queries } = createService()

  await service.findAllByFieldLength('0 || true' as any)

  assert.ok(!JSON.stringify(queries[0]).includes('||'))
  assert.ok(Number.isNaN(queries[0].$expr.$lte[1]))
}

async function run() {
  await testFilterHasNoWhere()
  await testFilterKeepsTheSameSemantics()
  await testMaxLengthIsNotInterpolated()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
