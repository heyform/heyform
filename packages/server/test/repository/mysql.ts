import { createConnection } from 'mysql2/promise'
import { randomUUID } from 'node:crypto'

import {
  MysqlDatabase,
  MysqlFlavor,
  createMysqlPool,
  mysqlPoolOptions,
  openMysql
} from '../../src/database/mysql'

// Each contract runs against MySQL and MariaDB. The user needs CREATE and DROP DATABASE.
// caching_sha2_password needs the server key without TLS, which is fine for a local test server.
const TARGETS: Array<{ flavor: MysqlFlavor; url: string }> = [
  {
    flavor: 'mysql',
    url:
      process.env.MYSQL_TEST_URL ||
      'mysql://root:heyform@127.0.0.1:3306/?allowPublicKeyRetrieval=true'
  },
  {
    flavor: 'mariadb',
    url: process.env.MARIADB_TEST_URL || 'mysql://root:heyform@127.0.0.1:3307/'
  }
]

export interface MysqlTestContext {
  flavor: MysqlFlavor
  pool: ReturnType<typeof createMysqlPool>
  name: string
}

/**
 * Creates a temporary database on each target, opens it with migrations, runs `work`
 * and drops the database.
 */
export async function withMysql(
  prefix: string,
  work: (db: MysqlDatabase, context: MysqlTestContext) => Promise<void>,
  { runMigrations = true } = {}
) {
  for (const { flavor, url } of TARGETS) {
    const name = prefix + '_' + randomUUID().replace(/-/g, '')
    const admin = await createConnection(mysqlPoolOptions(url))
    try {
      await admin.query('CREATE DATABASE `' + name + '`')
      try {
        const target = new URL(url)
        target.pathname = '/' + name
        const pool = createMysqlPool(target.href)
        try {
          const db = await openMysql(pool, { runMigrations })
          try {
            await work(db, { flavor, pool, name })
          } catch (error) {
            if (error instanceof Error) error.message = `[${flavor}] ${error.message}`
            throw error
          }
        } finally {
          await pool.end()
        }
      } finally {
        await admin.query('DROP DATABASE `' + name + '`')
      }
    } finally {
      await admin.end()
    }
  }
}
