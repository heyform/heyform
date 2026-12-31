import { Inject, Injectable } from '@nestjs/common'
import { eq } from 'drizzle-orm'

import { PG_DB, PgDatabase } from './postgres'
import { forms, projects, teams } from './schema'

const tables = { teams, projects, forms }
type Entity = keyof typeof tables

@Injectable()
export class UidResolver {
  private readonly cache = new Map<string, bigint>()

  constructor(@Inject(PG_DB) private readonly db: PgDatabase) {}

  invalidate(entity: Entity, uid: string): void {
    this.cache.delete(entity + ':' + uid)
  }

  async resolve(entity: Entity, uid: string): Promise<bigint | null> {
    if (typeof uid !== 'string' || !/^[a-zA-Z0-9_-]{1,16}$/.test(uid)) return null
    const key = entity + ':' + uid
    let id = this.cache.get(key)
    if (id === undefined) {
      const table = tables[entity]
      const [row] = await this.db.select({ id: table.id }).from(table).where(eq(table.uid, uid))
      if (!row) return null
      id = row.id
      if (this.cache.size >= 4096) this.cache.delete(this.cache.keys().next().value)
    }
    this.cache.delete(key)
    this.cache.set(key, id)
    return id
  }
}
