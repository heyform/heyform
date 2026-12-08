import { NodePgDatabase, drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { existsSync } from 'fs'
import { resolve } from 'path'
import { Pool } from 'pg'

import * as schema from './schema'

export const PG_DB = Symbol('PG_DB')
export type PgDatabase = NodePgDatabase<typeof schema>

export async function openPostgres(pool: Pool): Promise<PgDatabase> {
  const client = await pool.connect()
  try {
    // Serialize startup migrations across replicas on a dedicated session.
    await client.query('SELECT pg_advisory_lock(48533924)')
    await migrate(drizzle(client), {
      migrationsFolder: resolve(
        existsSync('packages/server/drizzle') ? 'packages/server/drizzle' : 'drizzle'
      )
    })
  } finally {
    // Destroy the session, releasing its advisory lock even after migration failure.
    client.release(true)
  }
  return drizzle(pool, { schema })
}
