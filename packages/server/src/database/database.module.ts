import {
  DynamicModule,
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  OnApplicationShutdown
} from '@nestjs/common'
import { MongooseModule } from '@nestjs/mongoose'
import type { Pool as MysqlPoolType } from 'mysql2/promise'
import { Pool } from 'pg'

import { MongoService } from '../config/mongo'
import { ModelModule } from '../model/module'
import { MysqlUidResolver } from './mysql/uid-resolver'
import { UidResolver } from './uid-resolver'
import { DATABASE_DIALECT, DATABASE_URL } from '@environments'

import { MYSQL_DB, createMysqlPool, openMysql } from './mysql'
import { PG_DB, openPostgres } from './postgres'

@Injectable()
export class PostgresPool extends Pool implements OnApplicationShutdown {
  constructor() {
    if (!DATABASE_URL) throw new Error('DATABASE_URL is required for postgres')
    super({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5000 })
    const logger = new Logger(PostgresPool.name)
    this.on('error', error => logger.error('Idle PostgreSQL connection failed', error.stack))
  }
  onApplicationShutdown() {
    return this.end()
  }
}

// Covers MySQL 8.4+ and MariaDB 11.4+.
export const MysqlPool = Symbol('MysqlPool')
export type MysqlPool = MysqlPoolType

@Injectable()
class MysqlPoolShutdown implements OnApplicationShutdown {
  constructor(@Inject(MysqlPool) private readonly pool: MysqlPool) {}
  onApplicationShutdown() {
    return this.pool.end()
  }
}

function mysqlProviders(options: { runMigrations: boolean }) {
  return {
    providers: [
      {
        provide: MysqlPool,
        useFactory: () => {
          if (!DATABASE_URL) throw new Error('DATABASE_URL is required for mysql')
          return createMysqlPool(DATABASE_URL)
        }
      },
      MysqlPoolShutdown,
      {
        provide: MYSQL_DB,
        inject: [MysqlPool],
        useFactory: async (pool: MysqlPool) => {
          try {
            return await openMysql(pool, options)
          } catch (error) {
            await pool.end()
            throw error
          }
        }
      },
      MysqlUidResolver
    ],
    exports: [MysqlPool, MYSQL_DB, MysqlUidResolver]
  }
}

@Global()
@Module({})
export class DatabaseModule {
  static register(options = { runMigrations: true }): DynamicModule {
    return {
      module: DatabaseModule,
      ...(DATABASE_DIALECT === 'mongo'
        ? {
            imports: [MongooseModule.forRootAsync({ useClass: MongoService }), ModelModule],
            exports: [ModelModule]
          }
        : DATABASE_DIALECT === 'mysql'
          ? mysqlProviders(options)
          : {
              providers: [
                PostgresPool,
                {
                  provide: PG_DB,
                  inject: [PostgresPool],
                  useFactory: async (pool: PostgresPool) => {
                    try {
                      return await openPostgres(pool, options)
                    } catch (error) {
                      await pool.end()
                      throw error
                    }
                  }
                },
                UidResolver
              ],
              exports: [PostgresPool, PG_DB, UidResolver]
            })
    }
  }
}
