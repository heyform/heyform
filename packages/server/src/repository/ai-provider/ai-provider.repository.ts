export interface AIProviderRecord {
  provider: string
  baseUrl: string | null
  // Encrypted
  apiKey: string | null
}

export interface AIModelChoice {
  // One of AI_MODEL_SLOTS
  feature: string
  provider: string
  modelId: string
  modelName: string
}

export abstract class AIProviderRepository {
  abstract findAll(teamId: string): Promise<AIProviderRecord[]>
  // Replaces what the workspace has saved for the provider
  abstract save(teamId: string, record: AIProviderRecord): Promise<void>
  // Its models are no longer chosen for anything either
  abstract delete(teamId: string, provider: string): Promise<boolean>
  abstract findModels(teamId: string): Promise<AIModelChoice[]>
  // Replaces the feature's earlier choice. The provider has to be connected.
  abstract selectModel(teamId: string, choice: AIModelChoice): Promise<void>
  abstract clearModel(teamId: string, feature: string): Promise<boolean>
  // Every workspace's keys, for re-encrypting them
  abstract listApiKeys(): Promise<Array<{ id: string; apiKey: string }>>
  // Only if the key is still `previous`
  abstract replaceApiKey(id: string, previous: string, apiKey: string): Promise<boolean>
}
