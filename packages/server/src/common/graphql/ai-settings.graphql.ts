import { IsOptional, IsString, MaxLength } from 'class-validator'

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

  @Field({ nullable: true })
  baseUrl?: string

  // The model in use, on the provider it belongs to
  @Field({ nullable: true })
  modelId?: string
}

@ObjectType()
export class AISettingsType {
  @Field(type => [AIProviderType])
  providers: AIProviderType[]

  // The model from the server's environment, used until the workspace chooses its own
  @Field({ nullable: true })
  serverModelId?: string
}

@ObjectType()
export class AIModelType {
  @Field()
  id: string

  @Field()
  name: string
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
