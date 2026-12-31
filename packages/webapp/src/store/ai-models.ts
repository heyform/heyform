import { useRequest } from 'ahooks'
import { useEffect } from 'react'
import { create } from 'zustand'

import { createJSONStorage, persist } from 'zustand/middleware'

import { AI_MODELS_STORAGE_KEY } from '@/consts'
import { AIProviderModelsType } from '@/types'

// A list is read again after a day, or sooner with Refresh. One with an error, or none at all as
// a provider may be connected in another browser, is read again soon.
const LIST_TTL = 24 * 60 * 60_000
const FAILED_LIST_TTL = 30_000

// What this browser shows in the model pickers. Nothing here leaves it.
export interface AIModelPreferences {
  // `provider:modelId`
  favorites: string[]
  // Every model is on until the list is set
  enabled: Record<string, string[] | undefined>
  // The models moved up or down, first. The rest follow in the provider's order.
  order: Record<string, string[] | undefined>
}

type AIModelListKind = 'settings' | 'agent' | 'images'

interface AIModelsStoreType {
  lists: Record<string, { groups: AIProviderModelsType[]; expiresAt: number }>
  preferences: Record<string, AIModelPreferences>

  saveList: (key: string, groups: AIProviderModelsType[]) => void
  // The workspace's lists, e.g. after its providers change
  clearLists: (workspaceId: string, kind?: AIModelListKind) => void
  updatePreferences: (
    workspaceId: string,
    update: (preferences: AIModelPreferences) => Partial<AIModelPreferences>
  ) => void
}

const EMPTY_PREFERENCES: AIModelPreferences = { favorites: [], enabled: {}, order: {} }

export const useAIModelsStore = create<AIModelsStoreType>()(
  persist(
    set => ({
      lists: {},
      preferences: {},

      saveList: (key, groups) =>
        set(state => {
          const now = Date.now()
          // Drops the old ones
          const lists = Object.fromEntries(
            Object.entries(state.lists).filter(([, list]) => list.expiresAt > now)
          )
          const ttl =
            !groups.length || groups.some(group => group.error) ? FAILED_LIST_TTL : LIST_TTL
          return { lists: { ...lists, [key]: { groups, expiresAt: now + ttl } } }
        }),

      clearLists: (workspaceId, kind) =>
        set(state => ({
          lists: Object.fromEntries(
            Object.entries(state.lists).filter(
              ([key]) => !key.startsWith(`${workspaceId}:${kind ?? ''}`)
            )
          )
        })),

      updatePreferences: (workspaceId, update) =>
        set(state => {
          const current = state.preferences[workspaceId] ?? EMPTY_PREFERENCES
          return {
            preferences: {
              ...state.preferences,
              [workspaceId]: { ...current, ...update(current) }
            }
          }
        })
    }),
    {
      name: AI_MODELS_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage)
    }
  )
)

export function useAIModelPreferences(workspaceId: string) {
  const preferences = useAIModelsStore(state => state.preferences[workspaceId]) ?? EMPTY_PREFERENCES
  const updatePreferences = useAIModelsStore(state => state.updatePreferences)
  const update = (fn: (preferences: AIModelPreferences) => Partial<AIModelPreferences>) =>
    updatePreferences(workspaceId, fn)

  return {
    preferences,
    toggleFavorite: (value: string) =>
      update(({ favorites }) => ({
        favorites: favorites.includes(value)
          ? favorites.filter(row => row !== value)
          : [...favorites, value]
      })),
    setEnabled: (provider: string, ids: string[] | undefined) =>
      update(({ enabled }) => ({ enabled: { ...enabled, [provider]: ids } })),
    setOrder: (provider: string, ids: string[]) =>
      update(({ order }) => ({ order: { ...order, [provider]: ids } }))
  }
}

// The provider's models in the order picked here
export function arrangeModels<T extends { id: string }>(models: T[], order: string[] = []): T[] {
  const rank = (id: string) => {
    const index = order.indexOf(id)
    return index < 0 ? order.length : index
  }
  return models
    .map((model, index) => ({ model, index }))
    .sort((a, b) => rank(a.model.id) - rank(b.model.id) || a.index - b.index)
    .map(({ model }) => model)
}

// What the pickers offer: the models that are on, in their order
export function pickableGroups<T extends AIProviderModelsType>(
  groups: T[],
  { enabled, order }: AIModelPreferences
): T[] {
  return groups.map(group => {
    const ids = enabled[group.provider]
    return {
      ...group,
      models: arrangeModels(group.models, order[group.provider]).filter(
        model => !ids || ids.includes(model.id)
      )
    }
  })
}

// A list of models kept in this browser, so it isn't read from the providers each time
export function useCachedAIModels<T extends AIProviderModelsType>(
  workspaceId: string,
  kind: AIModelListKind,
  fetch: () => Promise<T[]>,
  ready = true
) {
  const key = `${workspaceId}:${kind}`
  const list = useAIModelsStore(state => state.lists[key])
  const saveList = useAIModelsStore(state => state.saveList)
  const isFresh = !!list && list.expiresAt > Date.now()

  const { loading, error, run } = useRequest(fetch, {
    manual: true,
    onSuccess: groups => saveList(key, groups)
  })

  useEffect(() => {
    if (ready && !isFresh) run()
  }, [key, ready, isFresh, run])

  return {
    data: list?.groups as T[] | undefined,
    loading: loading || (ready && !list && !error),
    error,
    refresh: run
  }
}
