import { BadRequestException, Injectable } from '@nestjs/common'
import { type LanguageModel, ToolChoiceViolationError, generateImage, generateText, tool } from 'ai'
import { createHash } from 'crypto'
import { z } from 'zod'

import { type AIImageShape, AI_IMAGE_PROVIDERS } from './ai-image-models'
import { modelNameFromId } from './ai-model-name'
import { TeamService } from './team.service'
import { OPENAI_API_KEY } from '@environments'
import { isTeamOwner } from '@model'
import { assertProviderProtocol } from '@utils'

import {
  AIModelChoice,
  AIProviderRecord,
  AIProviderRepository
} from '../repository/ai-provider/ai-provider.repository'
import { AIFeature, AI_FEATURES, FEATURES_WITH_TOOLS, LEGACY_AI_FEATURES } from './ai-features'
import {
  AIEffort,
  AIModel,
  AIProviderAccess,
  AIProviderOptions,
  AI_PROVIDERS,
  legacyOpenAIModel,
  openAIEfforts,
  openAIReads
} from './ai-providers'
import { aiProviderSecrets } from './integration-secrets'

const TEST_TIMEOUT = 60_000
const MAX_ERROR_LENGTH = 300

// Reading a list takes a second or so, and it rarely changes
const LIST_TTL = 10 * 60_000
const FAILED_LIST_TTL = 30_000
const MAX_LISTS = 500

function usesLegacyModel(feature: AIFeature) {
  return !!OPENAI_API_KEY && LEGACY_AI_FEATURES.includes(feature)
}

export interface AIProviderModels {
  provider: string
  models: AIModel[]
  error?: string
}

export interface AIChatModel extends Pick<AIModelChoice, 'provider' | 'modelId' | 'modelName'> {
  model: Exclude<LanguageModel, string>
  // How many tokens it can read, where the provider says so
  contextLength?: number
  efforts: AIEffort[]
  // What it can read when someone attaches it, where that is known
  reads: Pick<AIModel, 'images' | 'pdfs'>
  // Asks the model to send its thinking along
  providerOptions: AIProviderOptions
  // The provider's own explanation of an error, without the key
  explain: (error: unknown) => string
}

export interface AIImageMaker {
  modelName: string
  // The bytes of one image, in a format the provider picks
  generate: (prompt: string, shape: AIImageShape, abortSignal?: AbortSignal) => Promise<Uint8Array>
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
  assertProviderProtocol(url)
  if (url.username || url.password || url.search || url.hash) {
    throw new BadRequestException('Enter a valid base URL')
  }
  return url.href.replace(/\/+$/, '')
}

// The models each workspace's AI features use. Its owners connect providers with their own keys and
// choose a model for each feature.
@Injectable()
export class AIModelService {
  private readonly lists = new Map<string, { expiresAt: number; list: Promise<AIProviderModels> }>()

  constructor(
    private readonly providers: AIProviderRepository,
    private readonly teams: TeamService
  ) {}

  // Remote checks run outside the lock. Ownership may have changed in the meantime.
  private writeAsOwner<T>(teamId: string, userId: string, write: () => Promise<T>): Promise<T> {
    return this.teams.withMembershipLock(teamId, async () => {
      const team = await this.teams.findById(teamId)
      if (!team || !isTeamOwner(team, userId)) {
        throw new BadRequestException("You don't have permission to change the workspace settings")
      }
      return write()
    })
  }

  async findAll(teamId: string): Promise<AIProviderRecord[]> {
    // One that a later version added and this one doesn't know is left alone.
    return (await this.providers.findAll(teamId)).filter(row => AI_PROVIDERS.has(row.provider))
  }

  async findModels(teamId: string): Promise<AIModelChoice[]> {
    return (await this.providers.findModels(teamId)).filter(
      ({ feature, provider }) =>
        AI_PROVIDERS.has(provider) && AI_FEATURES.includes(feature as AIFeature)
    )
  }

  // The model chosen for the feature
  async choice(teamId: string, feature: AIFeature): Promise<AIModelChoice | undefined> {
    return (await this.findModels(teamId)).find(row => row.feature === feature)
  }

  // Only translations can fall back to the server key.
  async selectedModel(teamId: string, feature: AIFeature): Promise<LanguageModel | null> {
    const choice = await this.choice(teamId, feature)
    if (!choice) return usesLegacyModel(feature) ? legacyOpenAIModel() : null
    const row = (await this.findAll(teamId)).find(row => row.provider === choice.provider)
    return row ? getProvider(row.provider).model(access(row), choice.modelId) : null
  }

  // The model for one chat: the one its owner picked, or else the one chosen in the settings
  async chatModel(
    teamId: string,
    feature: AIFeature,
    picked?: { provider: string; modelId: string }
  ): Promise<AIChatModel> {
    const choice = await this.choice(teamId, feature)
    if (!choice) {
      throw new BadRequestException('Choose an AI model in the workspace settings first')
    }
    const { provider, modelId } = picked ?? choice
    const row = (await this.findAll(teamId)).find(row => row.provider === provider)
    if (!picked && !row) {
      throw new BadRequestException('Choose an AI model in the workspace settings first')
    }

    const list = row && (await this.recentList(teamId, row))
    const info = list?.models.find(({ id }) => id === modelId)
    const isChoice = provider === choice.provider && modelId === choice.modelId
    // A continued chat supplies its previous model too. Some SDKs put the ID in the URL.
    const canResume =
      list?.error && (isChoice || /^[\w-][\w.:@-]*(\/[\w-][\w.:@-]*)*$/.test(modelId))
    if (!row || (!info && !canResume)) {
      throw new BadRequestException("This model isn't available anymore. Choose another one.")
    }

    const credentials = access(row)
    const { model, thoughts } = getProvider(row.provider)
    const efforts = info?.efforts ?? (provider === 'openai' ? openAIEfforts(modelId) : [])
    const showThoughts = provider === 'openai' ? efforts.length > 0 : info?.thoughts
    return {
      provider: row.provider,
      modelId,
      modelName: info?.name ?? (isChoice ? choice.modelName : modelNameFromId(modelId)),
      model: model(credentials, modelId),
      contextLength: info?.contextLength,
      efforts,
      reads: info ?? (provider === 'openai' ? openAIReads(modelId) : {}),
      providerOptions: showThoughts ? (thoughts ?? {}) : {},
      explain: error => reason(error, credentials)
    }
  }

  // What makes images for the workspace. Its owners can leave this off.
  async imageMaker(teamId: string): Promise<AIImageMaker | undefined> {
    const choice = await this.choice(teamId, 'images')
    const row = choice && (await this.findAll(teamId)).find(row => row.provider === choice.provider)
    const provider = row && AI_IMAGE_PROVIDERS.get(row.provider)
    if (!provider) return
    const credentials = access(row)
    const model = provider.model(credentials, choice.modelId)
    return {
      modelName: choice.modelName,
      generate: async (prompt, shape, abortSignal) => {
        const { image } = await generateImage({
          model,
          prompt,
          ...provider.options(shape),
          // Each try can cost money
          maxRetries: 1,
          abortSignal
        })
        return image.uint8Array
      },
      explain: error => reason(error, credentials)
    }
  }

  async isConfigured(teamId: string, feature: AIFeature): Promise<boolean> {
    return usesLegacyModel(feature) || !!(await this.choice(teamId, feature))
  }

  async getModel(teamId: string, feature: AIFeature): Promise<LanguageModel> {
    const model = await this.selectedModel(teamId, feature)
    if (!model) throw new BadRequestException('Choose an AI model in the workspace settings first')
    return model
  }

  // Saves the key once the provider has accepted it
  async connect(
    teamId: string,
    id: string,
    input: AIProviderAccess & { clearApiKey?: boolean },
    userId: string
  ): Promise<void> {
    const provider = getProvider(id)
    const baseUrl = provider.needsBaseUrl ? parseBaseUrl(input.baseUrl) : undefined
    const newKey = input.clearApiKey ? undefined : input.apiKey?.trim()
    const saved =
      !newKey && !input.clearApiKey
        ? (await this.findAll(teamId)).find(row => row.provider === id)
        : undefined
    // A saved key only goes to the address it was entered for
    if (saved?.apiKey && (saved.baseUrl ?? undefined) !== baseUrl) {
      throw new BadRequestException('Enter the API key again for the new address')
    }
    const apiKey = newKey || (saved && access(saved).apiKey)
    if (!apiKey && !provider.needsBaseUrl) throw new BadRequestException('Enter an API key')

    const { models, error } = await this.list(id, { apiKey, baseUrl })
    if (error) throw new BadRequestException(error)
    if (!models.length) throw new BadRequestException('This key has no models that HeyForm can use')
    const makesImages = (await this.choice(teamId, 'images'))?.provider === id
    const images = makesImages ? await this.listImages(id, { apiKey, baseUrl }) : undefined

    await this.writeAsOwner(teamId, userId, async () => {
      if (saved) await this.assertStillConnected(teamId, saved)
      await this.providers.save(teamId, {
        provider: id,
        baseUrl: baseUrl ?? null,
        apiKey: newKey ? aiProviderSecrets.encrypt(newKey) : (saved?.apiKey ?? null)
      })
      this.clearLists(teamId)
      // The new key may not be able to use what was chosen with the old one.
      for (const { feature, provider, modelId } of await this.findModels(teamId)) {
        const usable = feature === 'images' ? images : { models, error: undefined }
        if (
          provider === id &&
          usable &&
          !usable.error &&
          !usable.models.some(model => model.id === modelId)
        ) {
          await this.providers.clearModel(teamId, feature)
        }
      }
    })
  }

  private async assertStillConnected(teamId: string, row: AIProviderRecord) {
    const current = (await this.findAll(teamId)).find(item => item.provider === row.provider)
    if (!current || current.apiKey !== row.apiKey || current.baseUrl !== row.baseUrl) {
      throw new BadRequestException('Connect this AI provider first')
    }
  }

  async disconnect(teamId: string, provider: string, userId: string): Promise<boolean> {
    return this.writeAsOwner(teamId, userId, async () => {
      const deleted = await this.providers.delete(teamId, provider)
      this.clearLists(teamId)
      return deleted
    })
  }

  private clearLists(teamId: string) {
    for (const key of this.lists.keys()) if (key.startsWith(`${teamId} `)) this.lists.delete(key)
  }

  // What can be chosen, from every connected provider
  async listModels(teamId: string): Promise<AIProviderModels[]> {
    return Promise.all((await this.findAll(teamId)).map(row => this.recentList(teamId, row, true)))
  }

  // The same for everyone in the workspace, so it doesn't ask the providers each time
  async listRecentModels(teamId: string): Promise<AIProviderModels[]> {
    return Promise.all((await this.findAll(teamId)).map(row => this.recentList(teamId, row)))
  }

  // The same for images. Only from the providers that have models for them.
  async listImageModels(teamId: string): Promise<AIProviderModels[]> {
    const lists = (await this.findAll(teamId)).map(async row => {
      try {
        return await this.listImages(row.provider, access(row))
      } catch (error) {
        return { provider: row.provider, models: [], error: error.message }
      }
    })
    return (await Promise.all(lists)).filter(list => list !== undefined)
  }

  private async listImages(
    provider: string,
    access: AIProviderAccess
  ): Promise<AIProviderModels | undefined> {
    const images = AI_IMAGE_PROVIDERS.get(provider)
    return images && this.list(provider, access, images)
  }

  private recentList(
    teamId: string,
    row: AIProviderRecord,
    refresh = false
  ): Promise<AIProviderModels> {
    // A key changed on another server gets a new list too.
    const fingerprint = createHash('sha256').update(JSON.stringify(row)).digest('hex')
    const key = `${teamId} ${row.provider} ${fingerprint}`
    const now = Date.now()
    for (const [key, { expiresAt }] of this.lists) if (expiresAt <= now) this.lists.delete(key)

    const recent = this.lists.get(key)
    if (recent && !refresh) return recent.list

    const entry = {
      expiresAt: now + LIST_TTL,
      list: Promise.resolve()
        .then(() => this.list(row.provider, access(row)))
        .catch(error => ({ provider: row.provider, models: [], error: error.message }))
    }
    this.lists.delete(key)
    if (this.lists.size >= MAX_LISTS) this.lists.delete(this.lists.keys().next().value!)
    this.lists.set(key, entry)
    entry.list.then(({ error }) => {
      if (error) entry.expiresAt = Date.now() + FAILED_LIST_TTL
    })
    return entry.list
  }

  private async list(
    provider: string,
    access: AIProviderAccess,
    { listModels }: Pick<ReturnType<typeof getProvider>, 'listModels'> = getProvider(provider)
  ): Promise<AIProviderModels> {
    try {
      return { provider, models: await listModels(access) }
    } catch (error) {
      return { provider, models: [], error: reason(error, access) }
    }
  }

  // Tries the model first, since a provider also lists models that a key can't use or that don't
  // support tools.
  async select(
    teamId: string,
    feature: AIFeature,
    provider: string,
    modelId: string,
    userId: string
  ): Promise<void> {
    const row = (await this.findAll(teamId)).find(row => row.provider === provider)
    if (!row) throw new BadRequestException('Connect this AI provider first')

    const credentials = access(row)
    if (feature === 'images') {
      // Trying it would cost money, so being on the list has to do
      const { models = [], error } = (await this.listImages(provider, credentials)) ?? {}
      if (error) throw new BadRequestException(error)
      const model = models.find(({ id }) => id === modelId)
      if (!model) {
        throw new BadRequestException("This model isn't available anymore. Choose another one.")
      }
      return this.save(teamId, row, { feature, provider, modelId, modelName: model.name }, userId)
    }

    // For its name, in case the provider has one
    const list = this.list(provider, credentials)
    const needsTools = FEATURES_WITH_TOOLS.has(feature)
    let calledPing = false
    try {
      const result = await generateText({
        model: getProvider(provider).model(credentials, modelId),
        prompt: needsTools ? 'Call the ping tool.' : 'Reply with OK.',
        tools: needsTools
          ? { ping: tool({ description: 'Tests the connection.', inputSchema: z.object({}) }) }
          : undefined,
        toolChoice: needsTools ? { type: 'tool', toolName: 'ping' } : undefined,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(TEST_TIMEOUT)
      })
      calledPing = result.toolCalls.some(call => call.toolName === 'ping' && !call.invalid)
    } catch (error) {
      if (!needsTools || !ToolChoiceViolationError.isInstance(error)) {
        throw new BadRequestException(`This model didn't work: ${reason(error, credentials)}`)
      }
    }
    if (needsTools && !calledPing) {
      throw new BadRequestException("This model doesn't support tool calls")
    }
    const { models } = await list
    const modelName = models.find(({ id }) => id === modelId)?.name ?? modelNameFromId(modelId)
    await this.save(teamId, row, { feature, provider, modelId, modelName }, userId)
  }

  private save(teamId: string, row: AIProviderRecord, choice: AIModelChoice, userId: string) {
    return this.writeAsOwner(teamId, userId, async () => {
      await this.assertStillConnected(teamId, row)
      await this.providers.selectModel(teamId, choice)
    })
  }

  // Turns the feature off
  clear(teamId: string, feature: AIFeature, userId: string): Promise<boolean> {
    return this.writeAsOwner(teamId, userId, () => this.providers.clearModel(teamId, feature))
  }
}
