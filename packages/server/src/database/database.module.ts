import { Global, Injectable, Module, OnApplicationShutdown } from '@nestjs/common'
import { MongooseModule } from '@nestjs/mongoose'
import { Pool } from 'pg'

import { MongoService } from '../config/mongo'
import { ModelModule } from '../model/module'
import { UidResolver } from './uid-resolver'
import { DATABASE_DIALECT, DATABASE_URL } from '@environments'

import { PG_DB, openPostgres } from './postgres'

@Injectable()
class PostgresPool extends Pool implements OnApplicationShutdown {
  constructor() {
    if (!DATABASE_URL) throw new Error('DATABASE_URL is required for postgres')
    super({ connectionString: DATABASE_URL })
  }
  onApplicationShutdown() {
    return this.end()
  }
}

@Global()
@Module(
  DATABASE_DIALECT === 'mongo'
    ? {
        imports: [MongooseModule.forRootAsync({ useClass: MongoService }), ModelModule],
        exports: [ModelModule]
      }
    : {
        providers: [
          PostgresPool,
          {
            provide: PG_DB,
            inject: [PostgresPool],
            useFactory: async (pool: PostgresPool) => {
              try {
                return await openPostgres(pool)
              } catch (error) {
                await pool.end()
                throw error
              }
            }
          },
          UidResolver
        ],
        exports: [PG_DB, UidResolver]
      }
)
export class DatabaseModule {}
