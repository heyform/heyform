export interface AIProviderRecord {
  provider: string
  baseUrl: string | null
  // Encrypted
  apiKey: string | null
  // Set on the provider whose model the workspace uses
  modelId: string | null
}

export abstract class AIProviderRepository {
  abstract findAll(teamId: string): Promise<AIProviderRecord[]>
  // Replaces what the workspace has saved for the provider
  abstract save(teamId: string, record: AIProviderRecord): Promise<void>
  // Uses this model from now on instead of any other
  abstract select(teamId: string, provider: string, modelId: string): Promise<void>
  abstract delete(teamId: string, provider: string): Promise<boolean>
  // Every workspace's keys, for re-encrypting them
  abstract listApiKeys(): Promise<Array<{ id: string; apiKey: string }>>
  // Only if the key is still `previous`
  abstract replaceApiKey(id: string, previous: string, apiKey: string): Promise<boolean>
}
