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
  // None of these is set while nothing is chosen
  provider?: string
  modelId?: string
  modelName?: string
}

export interface AISettingsType {
  providers: AIProviderType[]
  models: AIModelChoiceType[]
  // The model from the server's environment, used until the workspace chooses a default
  serverModelName?: string
}

export interface AIProviderModelsType {
  provider: string
  // The maker is only given where a provider has models of several companies
  models: { id: string; name: string; maker?: string; efforts?: string[] }[]
  // Why the provider gave no list
  error?: string
}
