export interface AIProviderType {
  id: string
  name: string
  // Where to create a key
  keyUrl?: string
  needsBaseUrl: boolean
  connected: boolean
  baseUrl?: string
}

export interface AIModelChoiceType {
  // `default`, or the feature that has its own model
  feature: string
  // Neither is set while nothing is chosen
  provider?: string
  modelId?: string
}

export interface AISettingsType {
  providers: AIProviderType[]
  models: AIModelChoiceType[]
  // The model from the server's environment, used until the workspace chooses a default
  serverModelId?: string
}

export interface AIProviderModelsType {
  provider: string
  models: { id: string; name: string }[]
  // Why the provider gave no list
  error?: string
}
