// sort-imports-ignore
// Comes first, as it removes empty base URLs before the SDK creates its default providers.
import {
  type AIModel,
  type AIProviderAccess,
  GOOGLE_IMAGE,
  GOOGLE_URL,
  OPENAI_URL,
  OPENROUTER_URL,
  bearer,
  getJson,
  listCustomRows,
  listGoogleRows,
  newestFirst,
  splitMaker
} from './ai-providers'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { ImageModel, generateImage } from 'ai'

import { modelNameFromId } from './ai-model-name'
import { safeFetch } from '@utils'

export const AI_IMAGE_SHAPES = ['square', 'landscape', 'portrait'] as const

export type AIImageShape = (typeof AI_IMAGE_SHAPES)[number]

type ImageOptions = Pick<
  Parameters<typeof generateImage>[0],
  'size' | 'aspectRatio' | 'providerOptions'
>

interface AIImageProvider {
  model: (access: AIProviderAccess, id: string) => ImageModel
  // Asks for a shape, in a quality that is good enough for a form
  options: (shape: AIImageShape) => ImageOptions
  // The models that make images, as far as the provider says
  listModels: (access: AIProviderAccess) => Promise<AIModel[]>
}

const SIZES = { square: '1024x1024', landscape: '1536x1024', portrait: '1024x1536' } as const
const RATIOS = { square: '1:1', landscape: '3:2', portrait: '2:3' } as const

const named = (id: string): AIModel => ({ id, name: modelNameFromId(id) })

const isImageModel = (row: any) =>
  row.architecture?.output_modalities?.includes('image') ??
  /image|dall-e|flux|diffusion|sdxl|seedream/i.test(row.id)

// By the same ids as AI_PROVIDERS. Anthropic and Mistral have no models for this.
const providers: Record<string, AIImageProvider> = {
  openai: {
    model: ({ apiKey }, id) => createOpenAI({ apiKey, baseURL: OPENAI_URL }).image(id),
    options: shape => ({
      size: SIZES[shape],
      providerOptions: { openai: { quality: 'medium', outputFormat: 'jpeg' } }
    }),
    listModels: async ({ apiKey }) =>
      newestFirst((await getJson(`${OPENAI_URL}/models`, bearer(apiKey)))?.data ?? [])
        .map(({ id }) => String(id))
        .filter(id => /^(chat)?gpt-image-/.test(id))
        .map(named)
  },
  google: {
    model: ({ apiKey }, id) => createGoogleGenerativeAI({ apiKey, baseURL: GOOGLE_URL }).image(id),
    options: shape => ({ aspectRatio: RATIOS[shape] }),
    listModels: async access =>
      (await listGoogleRows(access))
        // The SDK can't use the others
        .filter(({ name }) => name.startsWith('models/gemini-') && GOOGLE_IMAGE.test(name))
        .map(({ name, displayName }) => {
          const id = name.replace(/^models\//, '')
          return { id, name: displayName || modelNameFromId(id) }
        })
  },
  openrouter: {
    model: ({ apiKey }, id) =>
      createOpenAICompatible({
        name: 'openrouter',
        apiKey,
        baseURL: OPENROUTER_URL
      }).imageModel(id),
    options: shape => ({ providerOptions: { openrouter: { aspect_ratio: RATIOS[shape] } } }),
    listModels: async ({ apiKey }) => {
      const body = await getJson(`${OPENROUTER_URL}/images/models`, bearer(apiKey))
      return newestFirst(body?.data ?? []).map(row => ({ id: row.id, ...splitMaker(row) }))
    }
  },
  custom: {
    model: ({ apiKey, baseUrl }, id) =>
      createOpenAICompatible({
        name: 'custom',
        apiKey,
        baseURL: baseUrl!,
        fetch: safeFetch
      }).imageModel(id),
    options: shape => ({ size: SIZES[shape] }),
    // Few of these say what a model is for, so it can also go by the name
    listModels: async access =>
      (await listCustomRows(access)).filter(isImageModel).map(row => {
        const id = String(row.id)
        return { id, name: row.name && row.name !== id ? String(row.name) : modelNameFromId(id) }
      })
  }
}

export const AI_IMAGE_PROVIDERS = new Map(Object.entries(providers))
