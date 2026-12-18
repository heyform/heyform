/* eslint-disable no-console */
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { isDeepStrictEqual } = require('node:util')

const databases = ['mongo', 'postgres', 'mysql', 'mariadb']

function load(directory) {
  return Object.fromEntries(
    databases.map(db => {
      const path = join(directory, db + '.json')
      const result = JSON.parse(readFileSync(path, 'utf8'))
      assert.equal(result.failed, 0, path + ' contains failed tests')
      const supported = Object.keys(result.supported)
      assert.ok(
        supported.length && result.cases.some(c => c.requests.length),
        path + ' is incomplete'
      )
      assert.equal(
        new Set(result.cases.map(c => c.name)).size,
        result.cases.length,
        path + ' contains duplicate cases'
      )
      const requests = result.cases.flatMap(c => c.requests)
      const observed = new Set(requests.map(r => r.document))
      const success = new Set(
        requests.filter(r => r.status === 200 && !r.errors.length).map(r => r.document)
      )
      const count = set => supported.filter(id => set.has(id)).length
      const operations = new Set(requests.map(r => r.operation))
      console.log(
        `${db} · ${result.cases.length} tests, ${requests.length} GraphQL requests, ${operations.size} operations, ` +
          `web documents ${count(observed)}/${supported.length} observed, ${count(success)} without errors, ` +
          `${result.unsupported.length} known unsupported roots`
      )
      return [db, result]
    })
  )
}

function describe(request) {
  if (!request) return 'absent'
  return [
    request.operation,
    request.document.slice(0, 10),
    request.status,
    ...request.errors,
    request.shape.slice(0, 10)
  ].join(' ')
}

function differences(a, b) {
  const changes = []
  for (const key of ['supported', 'unsupported']) {
    if (!isDeepStrictEqual(a[key], b[key])) changes.push(key + ' web contracts changed')
  }
  const index = r => new Map(r.cases.map(c => [c.name, c.requests]))
  const left = index(a),
    right = index(b)
  for (const name of new Set([...left.keys(), ...right.keys()])) {
    const x = left.get(name),
      y = right.get(name)
    if (!x || !y) {
      changes.push(name + (x ? ' removed' : ' added'))
      continue
    }
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if (!isDeepStrictEqual(x[i], y[i]))
        changes.push(name + ' · ' + describe(x[i]) + ' → ' + describe(y[i]))
    }
  }
  return changes
}

function compare(directory, baseline) {
  const current = load(directory)
  const previous = baseline && load(baseline)
  const changes = []
  for (const db of databases) {
    if (db !== 'mongo')
      changes.push(...differences(current.mongo, current[db]).map(c => 'mongo → ' + db + ' · ' + c))
    if (previous)
      changes.push(
        ...differences(previous[db], current[db]).map(c => db + ' baseline → candidate · ' + c)
      )
  }
  return changes
}

if (require.main === module) {
  const [directory, baseline] = process.argv.slice(2)
  assert.ok(directory, 'Usage: node compare-graphql.js <candidate-directory> [baseline-directory]')
  const changes = compare(directory, baseline)
  console.log('GraphQL differences: ' + changes.length)
  if (changes.length) {
    console.error(changes.join('\n'))
    process.exitCode = 1
  }
}

module.exports = { compare }
