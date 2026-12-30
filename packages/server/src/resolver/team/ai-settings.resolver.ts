import { BadRequestException } from '@nestjs/common'

import { AI_FEATURES, LEGACY_AI_FEATURES } from '../../service/ai-features'
import { modelNameFromId } from '../../service/ai-model-name'
import { AI_PROVIDERS } from '../../service/ai-providers'
import { Auth, Team, TeamGuard, User } from '@decorator'
import { OPENAI_API_KEY, OPENAI_GPT_MODEL } from '@environments'
import {
  AIProviderInput,
  AIProviderModelsType,
  AISettingsType,
  ClearAIModelInput,
  ConnectAIProviderInput,
  SelectAIModelInput,
  TeamDetailInput
} from '@graphql'
import { TeamModel, UserModel } from '@model'
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql'
import { AIModelService, RedisService } from '@service'

const HOURLY_REQUEST_LIMIT = 120

function assertOwner(team: TeamModel) {
  if (!team.isOwner) {
    throw new BadRequestException("You don't have permission to change the workspace settings")
  }
}

// The AI providers and the models of a workspace, for its owners. The keys never leave the server.
@Resolver()
@Auth()
export class AISettingsResolver {
  constructor(
    private readonly aiModelService: AIModelService,
    private readonly redisService: RedisService
  ) {}

  @Query(returns => AISettingsType)
  @TeamGuard()
  async aiSettings(
    @Team() team: TeamModel,
    @Args('input') _input: TeamDetailInput
  ): Promise<AISettingsType> {
    assertOwner(team)
    const connected = await this.aiModelService.findAll(team.id)
    const models = await this.aiModelService.findModels(team.id)

    return {
      legacyModel: OPENAI_API_KEY
        ? { name: modelNameFromId(OPENAI_GPT_MODEL), features: LEGACY_AI_FEATURES }
        : undefined,
      providers: [...AI_PROVIDERS].map(([id, { name, keyUrl, needsBaseUrl }]) => {
        const row = connected.find(row => row.provider === id)
        return {
          id,
          name,
          keyUrl,
          needsBaseUrl: !!needsBaseUrl,
          connected: !!row,
          hasApiKey: !!row?.apiKey,
          baseUrl: row?.baseUrl ?? undefined
        }
      }),
      models: AI_FEATURES.map(feature => models.find(row => row.feature === feature) ?? { feature })
    }
  }

  @Query(returns => [AIProviderModelsType])
  @TeamGuard()
  async aiModels(
    @Team() team: TeamModel,
    @Args('input') _input: TeamDetailInput
  ): Promise<AIProviderModelsType[]> {
    await this.assertCanCallProviders(team)
    return this.aiModelService.listModels(team.id)
  }

  @Query(returns => [AIProviderModelsType])
  @TeamGuard()
  async aiImageModels(
    @Team() team: TeamModel,
    @Args('input') _input: TeamDetailInput
  ): Promise<AIProviderModelsType[]> {
    await this.assertCanCallProviders(team)
    return this.aiModelService.listImageModels(team.id)
  }

  @Mutation(returns => Boolean)
  @TeamGuard()
  async connectAIProvider(
    @Team() team: TeamModel,
    @Args('input') { provider, apiKey, clearApiKey, baseUrl }: ConnectAIProviderInput,
    @User() user: UserModel
  ): Promise<boolean> {
    await this.assertCanCallProviders(team)
    await this.aiModelService.connect(team.id, provider, { apiKey, clearApiKey, baseUrl }, user.id)
    return true
  }

  @Mutation(returns => Boolean)
  @TeamGuard()
  async selectAIModel(
    @Team() team: TeamModel,
    @Args('input') { feature, provider, modelId }: SelectAIModelInput,
    @User() user: UserModel
  ): Promise<boolean> {
    await this.assertCanCallProviders(team)
    await this.aiModelService.select(team.id, feature, provider, modelId, user.id)
    return true
  }

  @Mutation(returns => Boolean)
  @TeamGuard()
  async clearAIModel(
    @Team() team: TeamModel,
    @Args('input') { feature }: ClearAIModelInput,
    @User() user: UserModel
  ): Promise<boolean> {
    assertOwner(team)
    return this.aiModelService.clear(team.id, feature, user.id)
  }

  @Mutation(returns => Boolean)
  @TeamGuard()
  async disconnectAIProvider(
    @Team() team: TeamModel,
    @Args('input') { provider }: AIProviderInput,
    @User() user: UserModel
  ): Promise<boolean> {
    assertOwner(team)
    return this.aiModelService.disconnect(team.id, provider, user.id)
  }

  private async assertCanCallProviders(team: TeamModel) {
    assertOwner(team)
    await this.redisService.throttler(`ai:settings:${team.id}`, HOURLY_REQUEST_LIMIT, '1h')
  }
}
