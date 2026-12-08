import { Module } from '@nestjs/common'

import { DATABASE_DIALECT } from '@environments'

import { ConnectionRepository, IntegrationRepository } from './integration.repository'
import { MongoConnectionRepository } from './mongo-connection.repository'
import { MongoIntegrationRepository } from './mongo-integration.repository'
import { PgConnectionRepository } from './pg-connection.repository'
import { PgIntegrationRepository } from './pg-integration.repository'

@Module({
  providers: [
    {
      provide: IntegrationRepository,
      useClass:
        DATABASE_DIALECT === 'postgres' ? PgIntegrationRepository : MongoIntegrationRepository
    },
    {
      provide: ConnectionRepository,
      useClass: DATABASE_DIALECT === 'postgres' ? PgConnectionRepository : MongoConnectionRepository
    }
  ],
  exports: [IntegrationRepository, ConnectionRepository]
})
export class IntegrationModule {}
