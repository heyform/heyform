import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator'

import { AIFeature, AIModelSlot, AI_FEATURES, AI_MODEL_SLOTS } from '../../service/ai-features'
import { TeamDetailInput } from './team.graphql'
import { Field, InputType, ObjectType } from '@nestjs/graphql'

@InputType()
export class AIProviderInput extends TeamDetailInput {
  @Field()
  @IsString()
  provider: string
}

@InputType()
export class ConnectAIProviderInput extends AIProviderInput {
  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  apiKey?: string

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  baseUrl?: string
}

@InputType()
export class SelectAIModelInput extends AIProviderInput {
  @Field(type => String)
  @IsIn(AI_MODEL_SLOTS)
  feature: AIModelSlot

  @Field()
  @IsString()
  @MaxLength(200)
  modelId: string
}

@InputType()
export class ResetAIModelInput extends TeamDetailInput {
  @Field(type => String)
  @IsIn(AI_FEATURES)
  feature: AIFeature
}

@ObjectType()
export class AIProviderType {
  @Field()
  id: string

  @Field()
  name: string

  // Where to create a key
  @Field({ nullable: true })
  keyUrl?: string

  @Field()
  needsBaseUrl: boolean

  @Field()
  connected: boolean

  @Field({ nullable: true })
  baseUrl?: string
}

@ObjectType()
export class AIModelChoiceType {
  @Field()
  feature: string

  // None of these is set while nothing is chosen
  @Field({ nullable: true })
  provider?: string

  @Field({ nullable: true })
  modelId?: string

  @Field({ nullable: true })
  modelName?: string
}

@ObjectType()
export class AISettingsType {
  @Field(type => [AIProviderType])
  providers: AIProviderType[]

  // The default, then every feature that can have its own
  @Field(type => [AIModelChoiceType])
  models: AIModelChoiceType[]

  // The model from the server's environment, used until the workspace chooses a default
  @Field({ nullable: true })
  serverModelName?: string
}

@ObjectType()
export class AIModelType {
  @Field()
  id: string

  @Field()
  name: string

  // Who made it, where a provider has models of several companies
  @Field({ nullable: true })
  maker?: string

  // How much it can be asked to think
  @Field(type => [String], { nullable: true })
  efforts?: string[]
}

@ObjectType()
export class AIProviderModelsType {
  @Field()
  provider: string

  @Field(type => [AIModelType])
  models: AIModelType[]

  // Why the provider gave no list
  @Field({ nullable: true })
  error?: string
}
