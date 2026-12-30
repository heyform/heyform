import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import { AgentChatRepository } from './agent-chat.repository'
import { MongoAgentChatRepository } from './mongo-agent-chat.repository'
import { MysqlAgentChatRepository } from './mysql-agent-chat.repository'
import { PgAgentChatRepository } from './pg-agent-chat.repository'

@Module({
  providers: [
    {
      provide: AgentChatRepository,
      useClass: byDialect<AgentChatRepository>({
        mongo: MongoAgentChatRepository,
        postgres: PgAgentChatRepository,
        mysql: MysqlAgentChatRepository
      })
    }
  ],
  exports: [AgentChatRepository]
})
export class AgentChatModule {}
