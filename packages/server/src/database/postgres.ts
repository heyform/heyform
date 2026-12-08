import { NodePgDatabase, drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { existsSync } from 'fs'
import { dirname, resolve } from 'path'
import { Pool } from 'pg'

import * as schema from './schema'

export const PG_DB = Symbol('PG_DB')
export type PgDatabase = NodePgDatabase<typeof schema>

function migrationsFolder(): string {
  for (let dir = __dirname; dirname(dir) !== dir; dir = dirname(dir)) {
    const folder = resolve(dir, 'drizzle')
    if (existsSync(resolve(folder, 'meta/_journal.json'))) return folder
  }
  throw new Error(`PostgreSQL migrations (drizzle/meta/_journal.json) not found above ${__dirname}`)
}

export async function openPostgres(pool: Pool, { runMigrations = true } = {}): Promise<PgDatabase> {
  if (!runMigrations) {
    await pool.query('SELECT 1')
    return drizzle(pool, { schema })
  }
  const client = await pool.connect()
  try {
    // Serialize startup migrations across replicas on a dedicated session.
    await client.query('SELECT pg_advisory_lock(48533924)')
    // Historical visit timestamps belong to the server's local calendar day.
    await client.query("SELECT set_config('TimeZone', $1, false)", [
      Intl.DateTimeFormat().resolvedOptions().timeZone
    ])
    await migrate(drizzle(client), { migrationsFolder: migrationsFolder() })
  } finally {
    // Destroy the session, releasing its advisory lock even after migration failure.
    client.release(true)
  }
  return drizzle(pool, { schema })
}
