import { BadRequestException } from '@nestjs/common'

import { AI_MODEL_SLOTS } from '../../service/ai-features'
import { AI_PROVIDERS } from '../../service/ai-providers'
import { Auth, Team, TeamGuard } from '@decorator'
import {
  AIProviderInput,
  AIProviderModelsType,
  AISettingsType,
  ConnectAIProviderInput,
  ResetAIModelInput,
  SelectAIModelInput,
  TeamDetailInput
} from '@graphql'
import { TeamModel } from '@model'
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
      providers: [...AI_PROVIDERS].map(([id, { name, keyUrl, needsBaseUrl }]) => {
        const row = connected.find(row => row.provider === id)
        return {
          id,
          name,
          keyUrl,
          needsBaseUrl: !!needsBaseUrl,
          connected: !!row,
          baseUrl: row?.baseUrl ?? undefined
        }
      }),
      models: AI_MODEL_SLOTS.map(
        feature => models.find(row => row.feature === feature) ?? { feature }
      ),
      serverModelName: this.aiModelService.serverModelName ?? undefined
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

  @Mutation(returns => Boolean)
  @TeamGuard()
  async connectAIProvider(
    @Team() team: TeamModel,
    @Args('input') { provider, apiKey, baseUrl }: ConnectAIProviderInput
  ): Promise<boolean> {
    await this.assertCanCallProviders(team)
    await this.aiModelService.connect(team.id, provider, { apiKey, baseUrl })
    return true
  }

  @Mutation(returns => Boolean)
  @TeamGuard()
  async selectAIModel(
    @Team() team: TeamModel,
    @Args('input') { feature, provider, modelId }: SelectAIModelInput
  ): Promise<boolean> {
    await this.assertCanCallProviders(team)
    await this.aiModelService.select(team.id, feature, provider, modelId)
    return true
  }

  @Mutation(returns => Boolean)
  @TeamGuard()
  async resetAIModel(
    @Team() team: TeamModel,
    @Args('input') { feature }: ResetAIModelInput
  ): Promise<boolean> {
    assertOwner(team)
    return this.aiModelService.reset(team.id, feature)
  }

  @Mutation(returns => Boolean)
  @TeamGuard()
  async disconnectAIProvider(
    @Team() team: TeamModel,
    @Args('input') { provider }: AIProviderInput
  ): Promise<boolean> {
    assertOwner(team)
    return this.aiModelService.disconnect(team.id, provider)
  }

  private async assertCanCallProviders(team: TeamModel) {
    assertOwner(team)
    await this.redisService.throttler(`ai:settings:${team.id}`, HOURLY_REQUEST_LIMIT, '1h')
  }
}
