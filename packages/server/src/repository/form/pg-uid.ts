import { inArray } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

// Match UidResolver's key format when filtering a batch in one query.
export function isUid(value: string) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,16}$/.test(value)
}

export function uidIn(column: AnyPgColumn<{ data: string }>, ids: string[]) {
  return inArray(column, ids.filter(isUid))
}
