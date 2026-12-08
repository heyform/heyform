import { Module } from '@nestjs/common'

import { DB_DRIVER } from '@environments'

import { ApiKeyRepository } from './api-key.repository'
import { MongoApiKeyRepository } from './mongo-api-key.repository'
import { PgApiKeyRepository } from './pg-api-key.repository'

@Module({
  providers: [
    {
      provide: ApiKeyRepository,
      useClass: DB_DRIVER === 'postgres' ? PgApiKeyRepository : MongoApiKeyRepository
    }
  ],
  exports: [ApiKeyRepository]
})
export class ApiKeyModule {}
