import { AIProviderModelsType } from './ai'

export interface AgentModelType {
  provider: string
  modelId: string
  modelName: string
}

export interface AgentModelsType extends AIProviderModelsType {
  name: string
}

export interface AgentChatSummaryType {
  id: string
  title: string
  updatedAt: string
}

export interface AgentChatType<T> extends AgentChatSummaryType {
  messages: T[]
}
