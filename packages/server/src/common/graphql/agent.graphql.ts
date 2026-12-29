import { AIProviderModelsType } from './ai-settings.graphql'
import { TeamDetailInput } from './team.graphql'
import { Field, InputType, ObjectType } from '@nestjs/graphql'
import GraphQLJSON from 'graphql-type-json'

@InputType()
export class AgentChatInput extends TeamDetailInput {
  @Field()
  chatId: string
}

@InputType()
export class CreateAgentChatInput extends TeamDetailInput {
  @Field()
  title: string
}

@InputType()
export class RenameAgentChatInput extends AgentChatInput {
  @Field()
  title: string
}

@ObjectType()
export class AgentChatSummaryType {
  @Field()
  id: string

  @Field()
  title: string

  @Field()
  updatedAt: Date
}

@ObjectType()
export class AgentChatType extends AgentChatSummaryType {
  @Field(type => GraphQLJSON)
  messages: unknown[]
}

@ObjectType()
export class AgentModelsType extends AIProviderModelsType {
  @Field()
  name: string
}
