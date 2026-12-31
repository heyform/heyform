import { SQL, sql } from 'drizzle-orm'
import { MySql2Database, drizzle } from 'drizzle-orm/mysql2'
import { migrate } from 'drizzle-orm/mysql2/migrator'
import { existsSync } from 'fs'
import { Pool, PoolOptions, createPool } from 'mysql2/promise'
import { dirname, resolve } from 'path'

import * as schema from './schema'

export const MYSQL_DB = Symbol('MYSQL_DB')
export type MysqlDatabase = MySql2Database<typeof schema>
export type MysqlFlavor = 'mysql' | 'mariadb'

const MIN_VERSIONS: Record<MysqlFlavor, [number, number]> = { mysql: [8, 4], mariadb: [11, 4] }
const flavors = new WeakMap<object, MysqlFlavor>()

// The repositories depend on these driver settings, so a URL can't change them.
const FIXED_OPTIONS = [
  'supportBigNumbers',
  'bigNumberStrings',
  'timezone',
  'dateStrings',
  'typeCast'
]

/**
 * mysql2 reads URL query parameters as options but ignores the `ssl-mode` that MySQL clients
 * and hosting providers use, which would silently connect without TLS. Map it to `ssl`:
 * REQUIRED encrypts, VERIFY_CA and VERIFY_IDENTITY also verify the server certificate.
 */
function mysqlUrl(url: string): { uri: string; ssl?: PoolOptions['ssl'] } {
  const parsed = new URL(url)
  const params = parsed.searchParams
  for (const key of FIXED_OPTIONS) params.delete(key)
  const mode = (params.get('ssl-mode') ?? params.get('sslmode'))?.toUpperCase()
  params.delete('ssl-mode')
  params.delete('sslmode')
  if (params.get('ssl') === 'true') params.set('ssl', '{}')
  if (mode === undefined || mode === 'DISABLED') return { uri: parsed.href }
  if (mode === 'REQUIRED') return { uri: parsed.href, ssl: { rejectUnauthorized: false } }
  if (mode === 'VERIFY_CA' || mode === 'VERIFY_IDENTITY') return { uri: parsed.href, ssl: {} }
  throw new Error(
    `Unsupported MySQL ssl-mode ${mode}. Use DISABLED, REQUIRED, VERIFY_CA or VERIFY_IDENTITY`
  )
}

export function mysqlPoolOptions(url: string): PoolOptions {
  return {
    ...mysqlUrl(url),
    connectTimeout: 5000,
    // IDs are int8 like PostgreSQL. Return them as strings so no precision is lost.
    supportBigNumbers: true,
    bigNumberStrings: true,
    timezone: 'Z',
    dateStrings: false
  }
}

// Every session uses UTC, so CURRENT_TIMESTAMP defaults match the Date values the app writes.
// Repositories follow PostgreSQL semantics, so transactions use READ COMMITTED like PG instead
// of REPEATABLE READ, which also avoids gap locks.
export function createMysqlPool(url: string): Pool {
  const pool = createPool(mysqlPoolOptions(url))
  pool.pool.on('connection', connection => {
    connection.query("SET time_zone = '+00:00', SESSION transaction_isolation = 'READ-COMMITTED'")
  })
  return pool
}

export function parseMysqlVersion(version: string): {
  flavor: MysqlFlavor
  major: number
  minor: number
} {
  const [major, minor] = version.split(/[.-]/).map(Number)
  return { flavor: /mariadb/i.test(version) ? 'mariadb' : 'mysql', major, minor }
}

export function assertSupportedVersion(version: string): MysqlFlavor {
  const { flavor, major, minor } = parseMysqlVersion(version)
  const [minMajor, minMinor] = MIN_VERSIONS[flavor]
  if (!(major > minMajor || (major === minMajor && minor >= minMinor))) {
    const name = flavor === 'mariadb' ? 'MariaDB' : 'MySQL'
    throw new Error(`${name} ${minMajor}.${minMinor} or later is required, found ${version}`)
  }
  return flavor
}

/** The server flavor detected when the database was opened. */
export function mysqlFlavor(db: MysqlDatabase): MysqlFlavor {
  const flavor = flavors.get(db)
  if (!flavor) throw new Error('MySQL database was not opened with openMysql')
  return flavor
}

/**
 * Compares a JSON column or expression with a JSON value. MySQL compares JSON documents
 * after CAST; MariaDB stores JSON as text and needs JSON_EQUALS. Null on either side is false.
 */
export function jsonEquals(
  db: MysqlDatabase,
  column: SQL | SQL.Aliased | unknown,
  value: unknown
): SQL {
  const json = JSON.stringify(value)
  return mysqlFlavor(db) === 'mariadb'
    ? sql`json_equals(${column}, ${json})`
    : sql`${column} = cast(${json} as json)`
}

function migrationsFolder(): string {
  for (let dir = __dirname; dirname(dir) !== dir; dir = dirname(dir)) {
    const folder = resolve(dir, 'drizzle-mysql')
    if (existsSync(resolve(folder, 'meta/_journal.json'))) return folder
  }
  throw new Error(
    `MySQL migrations (drizzle-mysql/meta/_journal.json) not found above ${__dirname}`
  )
}

export async function openMysql(pool: Pool, { runMigrations = true } = {}): Promise<MysqlDatabase> {
  const connection = await pool.getConnection()
  try {
    const [[row]] = (await connection.query('SELECT VERSION() AS version')) as any
    const flavor = assertSupportedVersion(row.version)
    if (runMigrations) {
      // Serialize startup migrations across replicas. MySQL DDL commits implicitly, so a
      // failed migration is not rolled back.
      // GET_LOCK is server-wide, so scope it to this database. Lock names are at most 64 characters.
      const [[lock]] = (await connection.query(
        "SELECT GET_LOCK(CONCAT('heyform_migrations:', LEFT(SHA2(DATABASE(), 256), 40)), 300) AS l"
      )) as any
      if (Number(lock.l) !== 1) throw new Error('Timed out waiting for the MySQL migration lock')
      await migrate(drizzle(connection), { migrationsFolder: migrationsFolder() })
    }
    const db = drizzle(pool, { schema, mode: 'default' })
    flavors.set(db, flavor)
    return db
  } finally {
    // Destroy the session, releasing its lock even after migration failure.
    connection.destroy()
  }
}
