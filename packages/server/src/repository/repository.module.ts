import { Module } from '@nestjs/common'

import { AgentChatModule } from './agent-chat/agent-chat.module'
import { AIProviderModule } from './ai-provider/ai-provider.module'
import { ApiKeyModule } from './api-key/api-key.module'
import { BrandKitModule } from './brand-kit/brand-kit.module'
import { FormRepositoryModule } from './form/form.module'
import { IntegrationModule } from './integration/integration.module'
import { ProjectModule } from './project/project.module'
import { SubmissionIpLimitModule } from './submission-ip-limit/submission-ip-limit.module'
import { SubmissionModule } from './submission/submission.module'
import { TeamModule } from './team/team.module'
import { UserRepositoryModule } from './user/user.module'

const modules = [
  BrandKitModule,
  UserRepositoryModule,
  TeamModule,
  ProjectModule,
  FormRepositoryModule,
  SubmissionModule,
  SubmissionIpLimitModule,
  IntegrationModule,
  ApiKeyModule,
  AIProviderModule,
  AgentChatModule
]

@Module({
  imports: modules,
  exports: modules
})
export class RepositoryModule {}
