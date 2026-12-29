export interface AgentModelType {
  modelId: string
  modelName: string
}

export interface AgentChatSummaryType {
  id: string
  title: string
  updatedAt: string
}

export interface AgentChatType<T> extends AgentChatSummaryType {
  messages: T[]
}
