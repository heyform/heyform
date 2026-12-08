import { Module } from '@nestjs/common'

import { DATABASE_DIALECT } from '@environments'

import { ApiKeyRepository } from './api-key.repository'
import { MongoApiKeyRepository } from './mongo-api-key.repository'
import { PgApiKeyRepository } from './pg-api-key.repository'

@Module({
  providers: [
    {
      provide: ApiKeyRepository,
      useClass: DATABASE_DIALECT === 'postgres' ? PgApiKeyRepository : MongoApiKeyRepository
    }
  ],
  exports: [ApiKeyRepository]
})
export class ApiKeyModule {}
