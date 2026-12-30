import { DynamicModule, Module, Type } from '@nestjs/common'

import { AgentChatResolver } from './agent-chat.resolver'
import { AgentChatService } from './agent-chat.service'
import { AgentController } from './agent.controller'
import { AgentService } from './agent.service'

import { AgentChatModule } from '../repository/agent-chat/agent-chat.module'

@Module({})
export class AgentModule {
  static register(serviceModule: Type<any>, restApiModule: DynamicModule): DynamicModule {
    return {
      module: AgentModule,
      imports: [serviceModule, restApiModule, AgentChatModule],
      controllers: [AgentController],
      providers: [AgentService, AgentChatService, AgentChatResolver]
    }
  }
}
