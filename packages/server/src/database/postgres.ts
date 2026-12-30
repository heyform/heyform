import { readMigrationFiles } from 'drizzle-orm/migrator'
import { NodePgDatabase, drizzle } from 'drizzle-orm/node-postgres'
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
  const migrations = readMigrationFiles({ migrationsFolder: migrationsFolder() })
  const client = await pool.connect()
  try {
    // Serialize startup migrations across replicas in one transaction. A transaction-mode
    // pooler keeps it on one backend, and its lock and settings end with it.
    await client.query('BEGIN')
    await client.query("SELECT set_config('lock_timeout', '300s', true)")
    await client.query('SELECT pg_advisory_xact_lock(48533924)')
    // Historical visit timestamps belong to the server's local calendar day.
    await client.query("SELECT set_config('TimeZone', $1, true)", [
      Intl.DateTimeFormat().resolvedOptions().timeZone
    ])
    await client.query('CREATE SCHEMA IF NOT EXISTS drizzle')
    await client.query(
      'CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)'
    )
    // Read under the lock, so a replica that waited skips what another one applied.
    const {
      rows: [last]
    } = await client.query(
      'SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1'
    )
    for (const migration of migrations) {
      if (last && Number(last.created_at) >= migration.folderMillis) continue
      for (const statement of migration.sql) await client.query(statement)
      await client.query(
        'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)',
        [migration.hash, migration.folderMillis]
      )
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    if ((error as { code?: string }).code === '55P03') {
      throw new Error('Timed out waiting for the PostgreSQL migration lock')
    }
    throw error
  } finally {
    client.release(true)
  }
  return drizzle(pool, { schema })
}
