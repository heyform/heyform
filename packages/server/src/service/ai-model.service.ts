import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { BadRequestException, Injectable } from '@nestjs/common'
import { type LanguageModel, generateText, tool } from 'ai'
import { z } from 'zod'

import { modelNameFromId } from './ai-model-name'
import { OPENAI_API_KEY, OPENAI_BASE_URL, OPENAI_GPT_MODEL } from '@environments'
import { helper } from '@heyform-inc/utils'

import {
  AIModelChoice,
  AIProviderRecord,
  AIProviderRepository
} from '../repository/ai-provider/ai-provider.repository'
import {
  AIFeature,
  AIModelSlot,
  AI_MODEL_SLOTS,
  DEFAULT_MODEL,
  SLOTS_WITH_TOOLS
} from './ai-features'
import {
  AIEffort,
  AIModel,
  AIProviderAccess,
  AIProviderOptions,
  AI_PROVIDERS
} from './ai-providers'
import { aiProviderSecrets } from './integration-secrets'

const TEST_TIMEOUT = 60_000
const MAX_ERROR_LENGTH = 300

// Reading a list takes a second or so, and it rarely changes
const LIST_TTL = 10 * 60_000
const FAILED_LIST_TTL = 30_000

export interface AIProviderModels {
  provider: string
  models: AIModel[]
  error?: string
}

export interface AIChatModel extends Pick<AIModelChoice, 'provider' | 'modelId' | 'modelName'> {
  model: LanguageModel
  efforts: AIEffort[]
  // Asks the model to send its thinking along
  providerOptions: AIProviderOptions
  // The provider's own explanation of an error, without the key
  explain: (error: unknown) => string
}

function getProvider(id: string) {
  if (!AI_PROVIDERS.has(id)) throw new BadRequestException('Unknown AI provider')
  return AI_PROVIDERS.get(id)!
}

// The provider's own explanation. Some repeat the key in it.
function reason(error: any, { apiKey }: AIProviderAccess): string {
  const message = String(error?.cause?.message || error?.message || error)
  return (apiKey ? message.split(apiKey).join('•••') : message).slice(0, MAX_ERROR_LENGTH)
}

function access({ apiKey, baseUrl }: AIProviderRecord): AIProviderAccess {
  try {
    return {
      apiKey: apiKey ? aiProviderSecrets.decrypt(apiKey) : undefined,
      baseUrl: baseUrl ?? undefined
    }
  } catch {
    throw new BadRequestException("The saved AI provider key can't be read. Enter it again.")
  }
}

function parseBaseUrl(value?: string): string {
  let url: URL
  try {
    url = new URL(value?.trim() || '')
  } catch {
    throw new BadRequestException('Enter a valid base URL')
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new BadRequestException('Enter a valid base URL')
  }
  return url.href.replace(/\/+$/, '')
}

// The models each workspace's AI features use. Its owners connect providers with their own keys and
// choose a default, and a different one for a feature if they like. Until then, the OPENAI_*
// variables of the server apply, if they're set.
@Injectable()
export class AIModelService {
  private readonly lists = new Map<string, { expiresAt: number; list: Promise<AIProviderModels> }>()

  constructor(private readonly providers: AIProviderRepository) {}

  get serverModelId(): string | null {
    return helper.isEmpty(OPENAI_API_KEY) ? null : OPENAI_GPT_MODEL
  }

  get serverModelName(): string | null {
    return this.serverModelId && modelNameFromId(this.serverModelId)
  }

  private serverModel(): LanguageModel {
    const apiKey = OPENAI_API_KEY
    return OPENAI_BASE_URL
      ? createOpenAICompatible({ name: 'openai', apiKey, baseURL: OPENAI_BASE_URL })(
          OPENAI_GPT_MODEL
        )
      : getProvider('openai').model({ apiKey }, OPENAI_GPT_MODEL)
  }

  async findAll(teamId: string): Promise<AIProviderRecord[]> {
    // One that a later version added and this one doesn't know is left alone.
    return (await this.providers.findAll(teamId)).filter(row => AI_PROVIDERS.has(row.provider))
  }

  async findModels(teamId: string): Promise<AIModelChoice[]> {
    return (await this.providers.findModels(teamId)).filter(
      ({ feature, provider }) =>
        AI_PROVIDERS.has(provider) && AI_MODEL_SLOTS.includes(feature as AIModelSlot)
    )
  }

  // The model chosen for the feature, or else the default
  async choice(teamId: string, feature: AIFeature): Promise<AIModelChoice | undefined> {
    const models = await this.findModels(teamId)
    return (
      models.find(row => row.feature === feature) ??
      models.find(row => row.feature === DEFAULT_MODEL)
    )
  }

  // The model chosen in the workspace settings, or null
  async selectedModel(teamId: string, feature: AIFeature): Promise<LanguageModel | null> {
    const choice = await this.choice(teamId, feature)
    const row = choice && (await this.findAll(teamId)).find(row => row.provider === choice.provider)
    return row ? getProvider(row.provider).model(access(row), choice.modelId) : null
  }

  // The model for one chat: the one its owner picked, or else the one chosen in the settings
  async chatModel(
    teamId: string,
    feature: AIFeature,
    picked?: { provider: string; modelId: string }
  ): Promise<AIChatModel> {
    const choice = await this.choice(teamId, feature)
    const { provider, modelId } = picked ?? choice ?? {}
    const row = (await this.findAll(teamId)).find(row => row.provider === provider)
    if (!choice || (!picked && !row)) {
      throw new BadRequestException('Choose an AI model in the workspace settings first')
    }

    const info = row && (await this.recentList(teamId, row)).models.find(({ id }) => id === modelId)
    const isChoice = provider === choice.provider && modelId === choice.modelId
    // Only what the picker offers. The ID ends up in a request made with the workspace's key.
    if (!row || (!info && !isChoice)) {
      throw new BadRequestException("This model isn't available anymore. Choose another one.")
    }

    const credentials = access(row)
    const { model, thoughts } = getProvider(row.provider)
    return {
      provider: row.provider,
      modelId: modelId!,
      modelName: info?.name ?? choice.modelName,
      model: model(credentials, modelId!),
      efforts: info?.efforts ?? [],
      providerOptions: (info?.thoughts ?? row.provider === 'openai') ? (thoughts ?? {}) : {},
      explain: error => reason(error, credentials)
    }
  }

  async isConfigured(teamId: string, feature: AIFeature): Promise<boolean> {
    return !!this.serverModelId || !!(await this.choice(teamId, feature))
  }

  async getModel(teamId: string, feature: AIFeature): Promise<LanguageModel> {
    const model = await this.selectedModel(teamId, feature)
    if (model) return model
    if (!this.serverModelId) {
      throw new BadRequestException('Choose an AI model in the workspace settings first')
    }
    return this.serverModel()
  }

  // Saves the key once the provider has accepted it
  async connect(teamId: string, id: string, input: AIProviderAccess): Promise<void> {
    const provider = getProvider(id)
    const apiKey = input.apiKey?.trim() || undefined
    const baseUrl = provider.needsBaseUrl ? parseBaseUrl(input.baseUrl) : undefined
    if (!apiKey && !provider.needsBaseUrl) throw new BadRequestException('Enter an API key')

    const { models, error } = await this.list(id, { apiKey, baseUrl })
    if (error) throw new BadRequestException(error)
    if (!models.length) throw new BadRequestException('This key has no models that HeyForm can use')

    await this.providers.save(teamId, {
      provider: id,
      baseUrl: baseUrl ?? null,
      apiKey: apiKey ? aiProviderSecrets.encrypt(apiKey) : null
    })
    // The new key may not be able to use what was chosen with the old one.
    for (const { feature, provider, modelId } of await this.findModels(teamId)) {
      if (provider === id && !models.some(model => model.id === modelId)) {
        await this.providers.clearModel(teamId, feature)
      }
    }
  }

  async disconnect(teamId: string, provider: string): Promise<boolean> {
    return this.providers.delete(teamId, provider)
  }

  // What can be chosen, from every connected provider
  async listModels(teamId: string): Promise<AIProviderModels[]> {
    return Promise.all(
      (await this.findAll(teamId)).map(async row => {
        try {
          return await this.list(row.provider, access(row))
        } catch (error: any) {
          return { provider: row.provider, models: [], error: error.message }
        }
      })
    )
  }

  // The same for everyone in the workspace, so it doesn't ask the providers each time
  async listRecentModels(teamId: string): Promise<AIProviderModels[]> {
    return Promise.all((await this.findAll(teamId)).map(row => this.recentList(teamId, row)))
  }

  private recentList(teamId: string, row: AIProviderRecord): Promise<AIProviderModels> {
    // A new key is encrypted differently, so it gets a new list.
    const key = [teamId, row.provider, row.apiKey, row.baseUrl].join(' ')
    const now = Date.now()
    for (const [key, { expiresAt }] of this.lists) if (expiresAt <= now) this.lists.delete(key)

    const recent = this.lists.get(key)
    if (recent) return recent.list

    const entry = {
      expiresAt: now + LIST_TTL,
      list: Promise.resolve()
        .then(() => this.list(row.provider, access(row)))
        .catch(error => ({ provider: row.provider, models: [], error: error.message }))
    }
    this.lists.set(key, entry)
    entry.list.then(({ error }) => {
      if (error) entry.expiresAt = Date.now() + FAILED_LIST_TTL
    })
    return entry.list
  }

  private async list(provider: string, access: AIProviderAccess): Promise<AIProviderModels> {
    try {
      return { provider, models: await getProvider(provider).listModels(access) }
    } catch (error) {
      return { provider, models: [], error: reason(error, access) }
    }
  }

  // Tries the model first, since a provider also lists models that a key can't use or that don't
  // support tools.
  async select(
    teamId: string,
    feature: AIModelSlot,
    provider: string,
    modelId: string
  ): Promise<void> {
    const row = (await this.findAll(teamId)).find(row => row.provider === provider)
    if (!row) throw new BadRequestException('Connect this AI provider first')

    const credentials = access(row)
    // For its name, in case the provider has one
    const list = this.list(provider, credentials)
    try {
      await generateText({
        model: getProvider(provider).model(credentials, modelId),
        prompt: 'Reply with OK.',
        tools: SLOTS_WITH_TOOLS.has(feature)
          ? { ping: tool({ description: 'Tests the connection.', inputSchema: z.object({}) }) }
          : undefined,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(TEST_TIMEOUT)
      })
    } catch (error) {
      throw new BadRequestException(`This model didn't work: ${reason(error, credentials)}`)
    }
    const { models } = await list
    const modelName = models.find(({ id }) => id === modelId)?.name ?? modelNameFromId(modelId)
    await this.providers.selectModel(teamId, { feature, provider, modelId, modelName })
  }

  // Goes back to the default model
  async reset(teamId: string, feature: AIFeature): Promise<boolean> {
    return this.providers.clearModel(teamId, feature)
  }
}
