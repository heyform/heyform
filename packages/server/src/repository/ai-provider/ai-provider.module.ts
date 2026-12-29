import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import { AIProviderRepository } from './ai-provider.repository'
import { MongoAIProviderRepository } from './mongo-ai-provider.repository'
import { MysqlAIProviderRepository } from './mysql-ai-provider.repository'
import { PgAIProviderRepository } from './pg-ai-provider.repository'

@Module({
  providers: [
    {
      provide: AIProviderRepository,
      useClass: byDialect<AIProviderRepository>({
        mongo: MongoAIProviderRepository,
        postgres: PgAIProviderRepository,
        mysql: MysqlAIProviderRepository
      })
    }
  ],
  exports: [AIProviderRepository]
})
export class AIProviderModule {}
