import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator'

import { AIFeature, AI_FEATURES } from '../../service/ai-features'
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
  @IsBoolean()
  clearApiKey?: boolean

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  baseUrl?: string
}

@InputType()
export class ClearAIModelInput extends TeamDetailInput {
  @Field(type => String)
  @IsIn(AI_FEATURES)
  feature: AIFeature
}

@InputType()
export class SelectAIModelInput extends AIProviderInput {
  @Field(type => String)
  @IsIn(AI_FEATURES)
  feature: AIFeature

  @Field()
  @IsString()
  @MaxLength(200)
  modelId: string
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

  @Field()
  hasApiKey: boolean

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
export class AILegacyModelType {
  @Field()
  name: string

  @Field(type => [String])
  features: string[]
}

@ObjectType()
export class AISettingsType {
  @Field(type => AILegacyModelType, { nullable: true })
  legacyModel?: AILegacyModelType

  @Field(type => [AIProviderType])
  providers: AIProviderType[]

  // One for every feature
  @Field(type => [AIModelChoiceType])
  models: AIModelChoiceType[]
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

  // Whether it can read what people attach. Null when the provider doesn't say.
  @Field({ nullable: true })
  images?: boolean

  @Field({ nullable: true })
  pdfs?: boolean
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
