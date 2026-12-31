import { getTableConfig } from 'drizzle-orm/mysql-core'

import * as schema from './schema'

// Generated key columns report the field they index.
const GENERATED_KEYS: Record<string, string> = {
  emailKey: 'email',
  scopeHash: 'scope',
  pendingKey: ''
}

function fieldsByKey(): Map<string, string[]> {
  const keys = new Map<string, string[]>()
  for (const table of Object.values(schema)) {
    const { columns, indexes } = getTableConfig(table as any)
    const fields = (names: string[]) =>
      names
        .map(name => columns.find(column => column.name === name)!)
        .map(column => {
          const key = Object.entries(table).find(([, value]) => value === column)![0]
          return GENERATED_KEYS[key] ?? key
        })
        .filter(Boolean)
    for (const column of columns) {
      if (column.isUnique) keys.set(column.uniqueName!, fields([column.name]))
    }
    for (const index of indexes) {
      if (index.config.unique)
        keys.set(
          index.config.name,
          fields(index.config.columns.map(column => (column as { name: string }).name))
        )
    }
  }
  return keys
}

let cache: Map<string, string[]> | undefined

/**
 * Maps a MySQL/MariaDB ER_DUP_ENTRY message to domain fields. MySQL names the key as
 * `table.key`; MariaDB names only the key.
 */
export function duplicateKeyFields(message: string): { fields: string[]; constraint?: string } {
  const key = /for key '([^']+)'/.exec(message)?.[1]
  if (!key) return { fields: [] }
  const name = key.split('.').pop()!
  if (name === 'PRIMARY') return { fields: ['id'], constraint: name }
  cache ??= fieldsByKey()
  return { fields: cache.get(name) ?? [], constraint: name }
}
