import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'

import { parse, print, visit } from 'graphql'

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

// Keep distinct projections of the same operation. Ignore formatting and field order.
export function documentId(query: string) {
  const document = visit(parse(query), {
    SelectionSet(node) {
      return {
        ...node,
        selections: [...node.selections].sort((a, b) => print(a).localeCompare(print(b)))
      }
    }
  })
  return digest(print(document))
}

const ANSWER_PATHS = ['answers', 'edits.from', 'edits.to'].map(
  path => '.submissions.submissions.' + path
)

// Every element contributes, including heterogeneous arrays. Never persist payloads.
export function shape(value: unknown, path = ''): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) {
    const items = value.map(item => shape(item, path)).sort()
    return '[' + items.join(',') + ']'
  }
  if (typeof value !== 'object') return typeof value
  const fields = Object.keys(value)
    .sort()
    .flatMap(key => {
      const field = shape((value as Record<string, unknown>)[key], path + '.' + key)
      // Mongo omits empty answer properties. SQL stores {}. Keep any nonempty properties.
      if (ANSWER_PATHS.includes(path) && key === 'properties' && field === '{}') return []
      return [JSON.stringify(key) + ':' + field]
    })
  return '{' + fields.join(',') + '}'
}

interface Observation {
  operation: string
  document: string
  status: number
  errors: string[]
  shape: string
}

export class GraphqlReport {
  private cases: { name: string; requests: Observation[] }[] = []
  private documents = new Map<string, string>()
  supported: Record<string, string> = {}
  unsupported: string[] = []

  // The E2E runner awaits each test before starting the next one.
  begin(suite: string, test: string) {
    this.cases.push({ name: suite + ' / ' + test, requests: [] })
  }

  record(
    operation: string,
    query: string,
    status: number,
    payload: { data?: unknown; errors?: { code?: string; extensions?: { code?: string } }[] }
  ) {
    if (operation === 'IntrospectionQuery') return
    if (!this.documents.has(query)) this.documents.set(query, documentId(query))
    this.cases[this.cases.length - 1].requests.push({
      operation,
      document: this.documents.get(query)!,
      status,
      errors: (payload?.errors ?? []).map(e => e.code ?? e.extensions?.code ?? 'UNKNOWN').sort(),
      shape: digest(shape(payload?.data))
    })
  }

  save(file: string, failed: number) {
    const cases = this.cases.map(({ name, requests }) => ({
      name,
      requests: requests.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    }))
    writeFileSync(
      file,
      JSON.stringify({ failed, supported: this.supported, unsupported: this.unsupported, cases }) +
        '\n'
    )
  }
}

export const report = process.env.E2E_GRAPHQL_REPORT ? new GraphqlReport() : undefined
