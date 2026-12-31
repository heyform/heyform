// sort-imports-ignore
// Remove empty base URLs before the SDK creates its default providers.
import { OPENAI_API_KEY, OPENAI_BASE_URL, OPENAI_GPT_MODEL } from '@environments'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createMistral } from '@ai-sdk/mistral'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import {
  type LanguageModel,
  type LanguageModelMiddleware,
  defaultSettingsMiddleware,
  type generateText,
  wrapLanguageModel
} from 'ai'
import { createHash } from 'crypto'

import { modelNameFromId } from './ai-model-name'
import { safeFetch } from '@utils'

export interface AIProviderAccess {
  apiKey?: string
  // Only for the providers that need one
  baseUrl?: string
}

// How much a model can be asked to think, from little to much
export const AI_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

export type AIEffort = (typeof AI_EFFORTS)[number]

export type AIProviderOptions = NonNullable<Parameters<typeof generateText>[0]['providerOptions']>

export interface AIModel {
  id: string
  name: string
  // Who made it, where a provider has models of several companies
  maker?: string
  // How many tokens it can read, where the provider says so
  contextLength?: number
  // The levels it accepts, if any
  efforts?: AIEffort[]
  // Can send along what it was thinking when asked to
  thoughts?: boolean
  // Whether it can read these when someone attaches them. Not set when the provider doesn't say.
  images?: boolean
  pdfs?: boolean
}

interface AIProvider {
  name: string
  // Where people create a key
  keyUrl?: string
  needsBaseUrl?: boolean
  model: (access: AIProviderAccess, id: string) => Exclude<LanguageModel, string>
  // Asks for a summary of the thinking. The providers without this send it anyway or never do.
  thoughts?: AIProviderOptions
  // The models that can chat and call tools, as far as the provider says. Fails if it doesn't
  // accept the key.
  listModels: (access: AIProviderAccess) => Promise<AIModel[]>
}

const LIST_TIMEOUT = 20_000

export const OPENAI_URL = 'https://api.openai.com/v1'
const ANTHROPIC_URL = 'https://api.anthropic.com/v1'
export const GOOGLE_URL = 'https://generativelanguage.googleapis.com/v1beta'
const MISTRAL_URL = 'https://api.mistral.ai/v1'
export const OPENROUTER_URL = 'https://openrouter.ai/api/v1'

// Only the server's own key may be sent to its configured OpenAI endpoint.
export function legacyOpenAIModel(): LanguageModel {
  return createOpenAICompatible({
    name: 'legacy',
    apiKey: OPENAI_API_KEY,
    baseURL: OPENAI_BASE_URL || OPENAI_URL
  })(OPENAI_GPT_MODEL)
}

export const bearer = (apiKey?: string): Record<string, string> =>
  apiKey ? { Authorization: `Bearer ${apiKey}` } : {}

function errorText(body: any): string | undefined {
  return [body?.error?.message, body?.error, body?.detail, body?.message].find(
    text => typeof text === 'string' && text
  )
}

export async function getJson(
  url: string,
  headers: Record<string, string>,
  request: typeof fetch = fetch
): Promise<any> {
  const response = await request(url, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(LIST_TIMEOUT)
  })
  const body: any = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(errorText(body) || `The provider answered with status ${response.status}`)
  }
  return body
}

const firstLength = (...values: unknown[]) =>
  values.find((value): value is number => typeof value === 'number' && value > 0)

export const newestFirst = (rows: any[]) =>
  [...rows].sort((a, b) => (b.created || 0) - (a.created || 0))

// OpenAI's list doesn't say what a model is for, so this goes by its name.
const OPENAI_CHAT = /^(gpt-|chatgpt-|o\d|ft:)/
const OPENAI_OTHER = /gpt-3\.5|audio|image|instruct|realtime|search|transcribe|tts/
const DATED = /-\d{4}-\d{2}-\d{2}$/

const efforts = (values?: readonly string[] | null) =>
  AI_EFFORTS.filter(effort => values?.includes(effort))

// It doesn't say how much a model can think either.
export function openAIEfforts(id: string): AIEffort[] {
  const name = id.replace(/^ft:/, '')
  if (/^o\d/.test(name)) return efforts(['low', 'medium', 'high'])
  const [, version] = /^gpt-(\d+(?:\.\d+)?)(?!\S*-chat)/.exec(name) ?? []
  if (!version || Number(version) < 5) return []
  if (name.startsWith('gpt-5-pro')) return ['high']
  const highest = Number(version) >= 5.6 ? 'max' : Number(version) >= 5.2 ? 'xhigh' : 'high'
  return AI_EFFORTS.slice(/-pro/.test(name) ? 1 : 0, AI_EFFORTS.indexOf(highest) + 1)
}

// Nor what a model can read. All but a few old ones can see, and those read PDFs too.
export function openAIReads(id: string): Pick<AIModel, 'images' | 'pdfs'> {
  const name = id.replace(/^ft:/, '')
  const isTextOnly = /^(gpt-4(-(\d|32k|turbo-preview)\S*)?|o1-(mini|preview)\S*|o3-mini\S*)(:|$)/
  const canSee = !isTextOnly.test(name)
  return { images: canSee, pdfs: canSee }
}

export function jsonTemperature(model: LanguageModel): number | undefined {
  const id = typeof model === 'string' ? model : model.modelId
  return openAIEfforts(id.slice(id.lastIndexOf('/') + 1)).length ? undefined : 0
}

// `Anthropic: Claude Opus 5.6`
export function splitMaker(row: { id: string; name?: string }): Pick<AIModel, 'name' | 'maker'> {
  const [, maker, name] = /^([^:]+): (.+)$/.exec(row.name ?? '') ?? []
  return { name: name || row.name || modelNameFromId(row.id), maker }
}

export async function listGoogleRows({ apiKey }: AIProviderAccess): Promise<any[]> {
  const body = await getJson(`${GOOGLE_URL}/models?pageSize=1000`, { 'x-goog-api-key': apiKey! })
  return (body?.models ?? []).filter((row: any) =>
    row.supportedGenerationMethods?.includes('generateContent')
  )
}

// Its list doesn't say which models make images
export const GOOGLE_IMAGE = /image|nano-banana/

export async function listCustomRows({ apiKey, baseUrl }: AIProviderAccess): Promise<any[]> {
  const body = await getJson(`${baseUrl}/models`, bearer(apiKey), safeFetch)
  const rows = Array.isArray(body) ? body : body?.data
  if (!Array.isArray(rows)) throw new Error('This address has no list of models')
  return rows
}

// SDK errors can include the request body, and parse errors can quote the response.
export function aiErrorDetails(model: LanguageModel, error: unknown, message: string) {
  const statusCode = (error as { statusCode?: unknown })?.statusCode
  return {
    provider: typeof model === 'string' ? undefined : model.provider,
    modelId: typeof model === 'string' ? model : model.modelId,
    statusCode: typeof statusCode === 'number' ? statusCode : undefined,
    message
  }
}

function openAIModels(rows: any[]): AIModel[] {
  const ids = newestFirst(rows)
    .map(({ id }) => String(id))
    .filter(id => OPENAI_CHAT.test(id) && !OPENAI_OTHER.test(id))
  // A dated version of a model that is listed anyway only makes the list longer.
  return ids
    .filter(id => !DATED.test(id) || !ids.includes(id.replace(DATED, '')))
    .map(id => {
      const efforts = openAIEfforts(id)
      return {
        id,
        name: modelNameFromId(id),
        // Not listed. All that can think read at least this much.
        contextLength: efforts.length ? 200_000 : undefined,
        efforts,
        thoughts: efforts.length > 0,
        ...openAIReads(id)
      }
    })
}

// OpenAI only summarizes the thinking of some models for organizations it has verified, and
// refuses the whole request otherwise. An answer without the summary is better than none.
const skipRefusedSummary: LanguageModelMiddleware = {
  specificationVersion: 'v4',
  wrapStream: async ({ doStream, params, model }) => {
    try {
      return await doStream()
    } catch (error: any) {
      if (error?.statusCode !== 400 || !/reasoning.summar/i.test(error.message)) throw error
      const openai = { ...params.providerOptions?.openai, reasoningSummary: null }
      return model.doStream({
        ...params,
        providerOptions: { ...params.providerOptions, openai }
      })
    }
  }
}

// A chat can go on with another provider's model, and these two are strict about the IDs of the
// tool calls before that.
function toolCallIds(accepted: RegExp): LanguageModelMiddleware {
  const accept = (id: string) =>
    accepted.test(id) ? id : createHash('sha256').update(id).digest('hex').slice(0, 9)
  return {
    specificationVersion: 'v4',
    transformParams: async ({ params }) => ({
      ...params,
      prompt: params.prompt.map(message =>
        message.role === 'assistant' || message.role === 'tool'
          ? ({
              ...message,
              content: message.content.map(part =>
                'toolCallId' in part ? { ...part, toolCallId: accept(part.toolCallId) } : part
              )
            } as typeof message)
          : message
      )
    })
  }
}

// The base URLs are always given. Without one, the AI SDK would read OPENAI_BASE_URL and the like
// and send a workspace's key to that server.
const providers: Record<string, AIProvider> = {
  openai: {
    name: 'OpenAI',
    keyUrl: 'https://platform.openai.com/api-keys',
    // Not stored at OpenAI. HeyForm sends the whole conversation each time.
    model: ({ apiKey }, id) =>
      wrapLanguageModel({
        model: createOpenAI({ apiKey, baseURL: OPENAI_URL })(id),
        middleware: [
          defaultSettingsMiddleware({
            settings: { providerOptions: { openai: { store: false } } }
          }),
          skipRefusedSummary
        ]
      }),
    thoughts: { openai: { reasoningSummary: 'auto' } },
    listModels: async ({ apiKey }) =>
      openAIModels((await getJson(`${OPENAI_URL}/models`, bearer(apiKey)))?.data ?? [])
  },
  anthropic: {
    name: 'Anthropic',
    keyUrl: 'https://platform.claude.com/settings/keys',
    model: ({ apiKey }, id) =>
      wrapLanguageModel({
        model: createAnthropic({ apiKey, baseURL: ANTHROPIC_URL })(id),
        middleware: toolCallIds(/^[\w-]+$/)
      }),
    thoughts: { anthropic: { thinking: { type: 'adaptive', display: 'summarized' } } },
    listModels: async ({ apiKey }) => {
      const body = await getJson(`${ANTHROPIC_URL}/models?limit=1000`, {
        'x-api-key': apiKey!,
        'anthropic-version': '2023-06-01'
      })
      return (body?.data ?? []).map((row: any) => ({
        id: row.id,
        name: row.display_name || modelNameFromId(row.id),
        contextLength: firstLength(row.max_input_tokens),
        efforts: AI_EFFORTS.filter(effort => row.capabilities?.effort?.[effort]?.supported),
        thoughts: !!row.capabilities?.thinking?.types?.adaptive?.supported,
        images: row.capabilities?.image_input?.supported,
        pdfs: row.capabilities?.pdf_input?.supported
      }))
    }
  },
  google: {
    name: 'Google Gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    model: ({ apiKey }, id) => createGoogleGenerativeAI({ apiKey, baseURL: GOOGLE_URL })(id),
    thoughts: { google: { thinkingConfig: { includeThoughts: true } } },
    listModels: async access =>
      (await listGoogleRows(access))
        .filter(
          ({ name }) => !/tts|audio|robotics|computer-use/.test(name) && !GOOGLE_IMAGE.test(name)
        )
        .map(row => ({
          id: row.name.replace(/^models\//, ''),
          name: row.displayName || modelNameFromId(row.name),
          contextLength: firstLength(row.inputTokenLimit),
          // It only says whether a model thinks. All of those take these three.
          efforts: row.thinking ? efforts(['low', 'medium', 'high']) : [],
          thoughts: !!row.thinking,
          // Not listed. All Gemini models read both, and the Gemma ones at least images.
          images: true,
          pdfs: /gemini/.test(row.name) || undefined
        }))
  },
  mistral: {
    name: 'Mistral',
    keyUrl: 'https://console.mistral.ai/api-keys',
    model: ({ apiKey }, id) =>
      wrapLanguageModel({
        model: createMistral({ apiKey, baseURL: MISTRAL_URL })(id),
        middleware: toolCallIds(/^[a-zA-Z0-9]{9}$/)
      }),
    listModels: async ({ apiKey }) => {
      const body = await getJson(`${MISTRAL_URL}/models`, bearer(apiKey))
      const rows = newestFirst(body?.data ?? []).filter(
        row => row.capabilities?.completion_chat && row.capabilities?.function_calling
      )
      // Every alias of a model is listed too. The one that stays up to date is enough.
      const latest = rows.map(row => row.id).filter(id => /-latest$/.test(id))
      return rows
        .filter(row => latest.includes(row.id) || !latest.some(id => row.aliases?.includes(id)))
        .map(row => ({
          id: row.id,
          name: modelNameFromId(row.id),
          contextLength: firstLength(row.max_context_length),
          efforts: efforts(row.reasoning_efforts),
          images: row.capabilities.vision,
          // Mistral extracts the text for models that can't see
          pdfs: true
        }))
    }
  },
  openrouter: {
    name: 'OpenRouter',
    keyUrl: 'https://openrouter.ai/settings/keys',
    model: ({ apiKey }, id) =>
      createOpenAICompatible({ name: 'openrouter', apiKey, baseURL: OPENROUTER_URL })(id),
    listModels: async ({ apiKey }) => {
      // The list is public, so the key needs a check of its own.
      const [, body] = await Promise.all([
        getJson(`${OPENROUTER_URL}/key`, bearer(apiKey)),
        getJson(`${OPENROUTER_URL}/models`, bearer(apiKey))
      ])
      return (
        newestFirst(body?.data ?? [])
          // Batch variants are priced for bulk jobs, not for someone waiting.
          .filter(row => row.supported_parameters?.includes('tools') && !/:batch$/.test(row.id))
          .map(row => ({
            id: row.id,
            ...splitMaker(row),
            contextLength: firstLength(row.top_provider?.context_length, row.context_length),
            efforts: row.supported_parameters.includes('reasoning_effort')
              ? efforts(row.reasoning?.supported_efforts)
              : [],
            images: row.architecture?.input_modalities?.includes('image'),
            // OpenRouter extracts the text for models that can't read them
            pdfs: true
          }))
      )
    }
  },
  custom: {
    name: 'OpenAI-compatible',
    needsBaseUrl: true,
    model: ({ apiKey, baseUrl }, id) =>
      createOpenAICompatible({ name: 'custom', apiKey, baseURL: baseUrl!, fetch: safeFetch })(id),
    listModels: async access =>
      (await listCustomRows(access)).map(row => {
        const id = String(row.id)
        return {
          id,
          name: row.name && row.name !== id ? String(row.name) : modelNameFromId(id),
          // vLLM and SGLang, llama.cpp, LiteLLM, Groq, DeepInfra, and routers like OpenRouter
          contextLength: firstLength(
            row.max_model_len,
            row.meta?.n_ctx,
            row.max_input_tokens,
            row.context_window,
            row.metadata?.context_length,
            row.context_length
          ),
          // Only routers like OpenRouter say this
          images: row.architecture?.input_modalities?.includes('image'),
          pdfs: row.architecture?.input_modalities?.includes('file')
        }
      })
  }
}

export const AI_PROVIDERS = new Map(Object.entries(providers))
