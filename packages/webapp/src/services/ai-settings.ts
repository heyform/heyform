import { apollo } from '@/utils'

import {
  AI_IMAGE_MODELS_GQL,
  AI_MODELS_GQL,
  AI_SETTINGS_GQL,
  CLEAR_AI_MODEL_GQL,
  CONNECT_AI_PROVIDER_GQL,
  DISCONNECT_AI_PROVIDER_GQL,
  SELECT_AI_MODEL_GQL
} from '@/consts'
import { AIProviderModelsType, AISettingsType } from '@/types'

export class AISettingsService {
  static async get(teamId: string): Promise<AISettingsType> {
    return apollo.query({
      query: AI_SETTINGS_GQL,
      variables: { input: { teamId } },
      fetchPolicy: 'no-cache'
    })
  }

  static async models(teamId: string): Promise<AIProviderModelsType[]> {
    return apollo.query({
      query: AI_MODELS_GQL,
      variables: { input: { teamId } },
      fetchPolicy: 'no-cache'
    })
  }

  // Those that make images, which the list above leaves out
  static async imageModels(teamId: string): Promise<AIProviderModelsType[]> {
    return apollo.query({
      query: AI_IMAGE_MODELS_GQL,
      variables: { input: { teamId } },
      fetchPolicy: 'no-cache'
    })
  }

  static async connect(
    teamId: string,
    provider: string,
    values: { apiKey?: string; baseUrl?: string; clearApiKey?: boolean }
  ) {
    return apollo.mutate({
      mutation: CONNECT_AI_PROVIDER_GQL,
      variables: { input: { teamId, provider, ...values } },
      context: { timeout: 60_000 }
    })
  }

  static async disconnect(teamId: string, provider: string) {
    return apollo.mutate({
      mutation: DISCONNECT_AI_PROVIDER_GQL,
      variables: { input: { teamId, provider } }
    })
  }

  static async select(teamId: string, feature: string, provider: string, modelId: string) {
    return apollo.mutate({
      mutation: SELECT_AI_MODEL_GQL,
      variables: { input: { teamId, feature, provider, modelId } },
      // The server tries the model first and gives it a minute
      context: { timeout: 70_000 }
    })
  }

  static async clear(teamId: string, feature: string) {
    return apollo.mutate({
      mutation: CLEAR_AI_MODEL_GQL,
      variables: { input: { teamId, feature } }
    })
  }
}
