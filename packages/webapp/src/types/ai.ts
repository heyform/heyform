export interface AIProviderType {
  id: string
  name: string
  // Where to create a key
  keyUrl?: string
  needsBaseUrl: boolean
  connected: boolean
  hasApiKey: boolean
  baseUrl?: string
}

export interface AIModelChoiceType {
  // The feature, e.g. `agent`
  feature: string
  // None of these is set while nothing is chosen
  provider?: string
  modelId?: string
  modelName?: string
}

export interface AISettingsType {
  providers: AIProviderType[]
  models: AIModelChoiceType[]
  legacyModel?: { name: string; features: string[] } | null
}

export interface AIProviderModelsType {
  provider: string
  // The maker is only given where a provider has models of several companies
  models: {
    id: string
    name: string
    maker?: string
    efforts?: string[]
    // What it can read. Not set where the provider doesn't say.
    images?: boolean | null
    pdfs?: boolean | null
  }[]
  // Why the provider gave no list
  error?: string
}
