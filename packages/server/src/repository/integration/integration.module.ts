import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import { ConnectionRepository, IntegrationRepository } from './integration.repository'
import { MongoConnectionRepository } from './mongo-connection.repository'
import { MongoIntegrationRepository } from './mongo-integration.repository'
import { MysqlConnectionRepository } from './mysql-connection.repository'
import { MysqlIntegrationRepository } from './mysql-integration.repository'
import { PgConnectionRepository } from './pg-connection.repository'
import { PgIntegrationRepository } from './pg-integration.repository'

@Module({
  providers: [
    {
      provide: IntegrationRepository,
      useClass: byDialect<IntegrationRepository>({
        mongo: MongoIntegrationRepository,
        postgres: PgIntegrationRepository,
        mysql: MysqlIntegrationRepository
      })
    },
    {
      provide: ConnectionRepository,
      useClass: byDialect<ConnectionRepository>({
        mongo: MongoConnectionRepository,
        postgres: PgConnectionRepository,
        mysql: MysqlConnectionRepository
      })
    }
  ],
  exports: [IntegrationRepository, ConnectionRepository]
})
export class IntegrationModule {}
