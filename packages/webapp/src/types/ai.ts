export interface AIProviderType {
  id: string
  name: string
  // Where to create a key
  keyUrl?: string
  needsBaseUrl: boolean
  connected: boolean
  baseUrl?: string
  // The model in use, on the provider it belongs to
  modelId?: string
}

export interface AISettingsType {
  providers: AIProviderType[]
  // The model from the server's environment, used until the workspace chooses its own
  serverModelId?: string
}

export interface AIProviderModelsType {
  provider: string
  models: { id: string; name: string }[]
  // Why the provider gave no list
  error?: string
}
