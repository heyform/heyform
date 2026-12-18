import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import { ApiKeyRepository } from './api-key.repository'
import { MongoApiKeyRepository } from './mongo-api-key.repository'
import { MysqlApiKeyRepository } from './mysql-api-key.repository'
import { PgApiKeyRepository } from './pg-api-key.repository'

@Module({
  providers: [
    {
      provide: ApiKeyRepository,
      useClass: byDialect<ApiKeyRepository>({
        mongo: MongoApiKeyRepository,
        postgres: PgApiKeyRepository,
        mysql: MysqlApiKeyRepository
      })
    }
  ],
  exports: [ApiKeyRepository]
})
export class ApiKeyModule {}
