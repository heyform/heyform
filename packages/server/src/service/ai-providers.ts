import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createMistral } from '@ai-sdk/mistral'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { type LanguageModel, defaultSettingsMiddleware, wrapLanguageModel } from 'ai'

import { modelNameFromId } from './ai-model-name'
import { safeFetch } from '@utils'

export interface AIProviderAccess {
  apiKey?: string
  // Only for the providers that need one
  baseUrl?: string
}

export interface AIModel {
  id: string
  name: string
  // Who made it, where a provider has models of several companies
  maker?: string
}

interface AIProvider {
  name: string
  // Where people create a key
  keyUrl?: string
  needsBaseUrl?: boolean
  model: (access: AIProviderAccess, id: string) => LanguageModel
  // The models that can chat and call tools, as far as the provider says. Fails if it doesn't
  // accept the key.
  listModels: (access: AIProviderAccess) => Promise<AIModel[]>
}

const LIST_TIMEOUT = 20_000

const OPENAI_URL = 'https://api.openai.com/v1'
const ANTHROPIC_URL = 'https://api.anthropic.com/v1'
const GOOGLE_URL = 'https://generativelanguage.googleapis.com/v1beta'
const MISTRAL_URL = 'https://api.mistral.ai/v1'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1'

const bearer = (apiKey?: string): Record<string, string> =>
  apiKey ? { Authorization: `Bearer ${apiKey}` } : {}

function errorText(body: any): string | undefined {
  return [body?.error?.message, body?.error, body?.detail, body?.message].find(
    text => typeof text === 'string' && text
  )
}

async function getJson(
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

const newestFirst = (rows: any[]) => [...rows].sort((a, b) => (b.created || 0) - (a.created || 0))

// OpenAI's list doesn't say what a model is for, so this goes by its name.
const OPENAI_CHAT = /^(gpt-|chatgpt-|o\d|ft:)/
const OPENAI_OTHER = /gpt-3\.5|audio|image|instruct|realtime|search|transcribe|tts/
const DATED = /-\d{4}-\d{2}-\d{2}$/

function openAIModels(rows: any[]): AIModel[] {
  const ids = newestFirst(rows)
    .map(({ id }) => String(id))
    .filter(id => OPENAI_CHAT.test(id) && !OPENAI_OTHER.test(id))
  // A dated version of a model that is listed anyway only makes the list longer.
  return ids
    .filter(id => !DATED.test(id) || !ids.includes(id.replace(DATED, '')))
    .map(id => ({ id, name: modelNameFromId(id) }))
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
        middleware: defaultSettingsMiddleware({
          settings: { providerOptions: { openai: { store: false } } }
        })
      }),
    listModels: async ({ apiKey }) =>
      openAIModels((await getJson(`${OPENAI_URL}/models`, bearer(apiKey))).data)
  },
  anthropic: {
    name: 'Anthropic',
    keyUrl: 'https://platform.claude.com/settings/keys',
    model: ({ apiKey }, id) => createAnthropic({ apiKey, baseURL: ANTHROPIC_URL })(id),
    listModels: async ({ apiKey }) => {
      const { data } = await getJson(`${ANTHROPIC_URL}/models?limit=1000`, {
        'x-api-key': apiKey!,
        'anthropic-version': '2023-06-01'
      })
      return data.map((row: any) => ({
        id: row.id,
        name: row.display_name || modelNameFromId(row.id)
      }))
    }
  },
  google: {
    name: 'Google Gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    model: ({ apiKey }, id) => createGoogleGenerativeAI({ apiKey, baseURL: GOOGLE_URL })(id),
    listModels: async ({ apiKey }) => {
      const { models } = await getJson(`${GOOGLE_URL}/models?pageSize=1000`, {
        'x-goog-api-key': apiKey!
      })
      return models
        .filter(
          (row: any) =>
            row.supportedGenerationMethods?.includes('generateContent') &&
            !/tts|image|audio|robotics|computer-use/.test(row.name)
        )
        .map((row: any) => ({
          id: row.name.replace(/^models\//, ''),
          name: row.displayName || modelNameFromId(row.name)
        }))
    }
  },
  mistral: {
    name: 'Mistral',
    keyUrl: 'https://console.mistral.ai/api-keys',
    model: ({ apiKey }, id) => createMistral({ apiKey, baseURL: MISTRAL_URL })(id),
    listModels: async ({ apiKey }) => {
      const { data } = await getJson(`${MISTRAL_URL}/models`, bearer(apiKey))
      const rows = newestFirst(data).filter(
        row => row.capabilities?.completion_chat && row.capabilities?.function_calling
      )
      // Every alias of a model is listed too. The one that stays up to date is enough.
      const latest = rows.map(row => row.id).filter(id => /-latest$/.test(id))
      return rows
        .filter(row => latest.includes(row.id) || !latest.some(id => row.aliases?.includes(id)))
        .map(row => ({ id: row.id, name: modelNameFromId(row.id) }))
    }
  },
  openrouter: {
    name: 'OpenRouter',
    keyUrl: 'https://openrouter.ai/settings/keys',
    model: ({ apiKey }, id) =>
      createOpenAICompatible({ name: 'openrouter', apiKey, baseURL: OPENROUTER_URL })(id),
    listModels: async ({ apiKey }) => {
      // The list is public, so the key needs a check of its own.
      await getJson(`${OPENROUTER_URL}/key`, bearer(apiKey))
      const { data } = await getJson(`${OPENROUTER_URL}/models`, bearer(apiKey))
      return (
        newestFirst(data)
          // Batch variants are priced for bulk jobs, not for someone waiting.
          .filter(row => row.supported_parameters?.includes('tools') && !/:batch$/.test(row.id))
          .map(row => {
            // `Anthropic: Claude Opus 5.6`
            const [, maker, name] = /^([^:]+): (.+)$/.exec(row.name) ?? []
            return { id: row.id, name: name || row.name || modelNameFromId(row.id), maker }
          })
      )
    }
  },
  custom: {
    name: 'OpenAI-compatible',
    needsBaseUrl: true,
    model: ({ apiKey, baseUrl }, id) =>
      createOpenAICompatible({ name: 'custom', apiKey, baseURL: baseUrl!, fetch: safeFetch })(id),
    listModels: async ({ apiKey, baseUrl }) => {
      const body = await getJson(`${baseUrl}/models`, bearer(apiKey), safeFetch)
      const rows = Array.isArray(body) ? body : body?.data
      if (!Array.isArray(rows)) throw new Error('This address has no list of models')
      return rows.map(row => {
        const id = String(row.id)
        return { id, name: row.name && row.name !== id ? String(row.name) : modelNameFromId(id) }
      })
    }
  }
}

export const AI_PROVIDERS = new Map(Object.entries(providers))
