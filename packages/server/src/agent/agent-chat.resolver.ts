import { AI_PROVIDERS } from '../service/ai-providers'
import { AgentChatService } from './agent-chat.service'
import { Auth, Team, TeamGuard, User } from '@decorator'
import {
  AIModelChoiceType,
  AgentChatInput,
  AgentChatSummaryType,
  AgentChatType,
  AgentModelsType,
  CreateAgentChatInput,
  RenameAgentChatInput,
  TeamDetailInput
} from '@graphql'
import { TeamModel, UserModel } from '@model'
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql'
import { AIModelService } from '@service'

function chatOwner(user: UserModel, team: TeamModel) {
  return { userId: user.id, teamId: team.id }
}

@Resolver()
@Auth()
export class AgentChatResolver {
  constructor(
    private readonly chats: AgentChatService,
    private readonly models: AIModelService
  ) {}

  // The model that answers, or null when the owners haven't chosen one yet
  @Query(returns => AIModelChoiceType, { nullable: true })
  @TeamGuard()
  agentModel(@Team() team: TeamModel, @Args('input') input: TeamDetailInput) {
    return this.models.choice(team.id, 'agent')
  }

  // What people can pick for a chat, from the providers the owners connected
  @Query(returns => [AgentModelsType])
  @TeamGuard()
  async agentModels(
    @Team() team: TeamModel,
    @Args('input') input: TeamDetailInput
  ): Promise<AgentModelsType[]> {
    return (await this.models.listRecentModels(team.id)).map(({ provider, models, error }) => ({
      provider,
      name: AI_PROVIDERS.get(provider)!.name,
      models,
      // The reason is for the owners, who see it in the settings
      error: error && "This provider can't be reached right now"
    }))
  }

  @Query(returns => [AgentChatSummaryType])
  @TeamGuard()
  agentChats(
    @Team() team: TeamModel,
    @User() user: UserModel,
    @Args('input') input: TeamDetailInput
  ) {
    return this.chats.findAll(chatOwner(user, team))
  }

  @Query(returns => AgentChatType)
  @TeamGuard()
  agentChat(
    @Team() team: TeamModel,
    @User() user: UserModel,
    @Args('input') input: AgentChatInput
  ) {
    return this.chats.findById(chatOwner(user, team), input.chatId)
  }

  @Mutation(returns => String)
  @TeamGuard()
  createAgentChat(
    @Team() team: TeamModel,
    @User() user: UserModel,
    @Args('input') input: CreateAgentChatInput
  ): Promise<string> {
    return this.chats.create(chatOwner(user, team), input.title)
  }

  @Mutation(returns => Boolean)
  @TeamGuard()
  renameAgentChat(
    @Team() team: TeamModel,
    @User() user: UserModel,
    @Args('input') input: RenameAgentChatInput
  ): Promise<boolean> {
    return this.chats.rename(chatOwner(user, team), input.chatId, input.title)
  }

  @Mutation(returns => Boolean)
  @TeamGuard()
  deleteAgentChat(
    @Team() team: TeamModel,
    @User() user: UserModel,
    @Args('input') input: AgentChatInput
  ): Promise<boolean> {
    return this.chats.delete(chatOwner(user, team), input.chatId)
  }
}
