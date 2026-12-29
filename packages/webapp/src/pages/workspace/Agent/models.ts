import { createContext, useContext, useState } from 'react'

import { useParam } from '@/utils'

import { AgentModelType, AgentModelsType } from '@/types'

import type { AgentMessage } from './chat'

export interface AgentModels {
  // The one the owners chose
  defaultModel?: AgentModelType | null
  // What can be picked instead. Empty until the providers have answered.
  groups: AgentModelsType[]
  loading: boolean
}

export const AgentModelsContext = createContext<AgentModels>({ groups: [], loading: false })

interface Picked {
  // Not set for the default, so it follows what the owners choose
  model?: AgentModelType
  effort?: string
}

const isSame = (a?: AgentModelType | null, b?: AgentModelType | null) =>
  a?.provider === b?.provider && a?.modelId === b?.modelId

function stored(key: string): Picked {
  try {
    return JSON.parse(localStorage.getItem(key)!) ?? {}
  } catch {
    return {}
  }
}

// The model and thinking level for the next message. A chat keeps its own, and a new one starts
// with what was picked last.
export function useAgentModel(messages: AgentMessage[] = []) {
  const { workspaceId } = useParam()
  const { defaultModel, groups, loading } = useContext(AgentModelsContext)
  const key = `HEYFORM_AGENT_MODEL_${workspaceId}`

  const [picked, setPicked] = useState<Picked>(() => {
    const { provider, modelId, modelName, effort } =
      [...messages].reverse().find(({ role }) => role === 'assistant')?.metadata ?? {}
    return provider && modelId && modelName
      ? { model: { provider, modelId, modelName }, effort }
      : stored(key)
  })

  const find = (model?: AgentModelType | null) =>
    groups
      .find(({ provider }) => provider === model?.provider)
      ?.models.find(({ id }) => id === model?.modelId)

  // Its provider may have been removed since. A provider that doesn't answer may be back soon.
  const isGone =
    !loading &&
    groups.length > 0 &&
    !find(picked.model) &&
    !groups.some(({ provider, error }) => provider === picked.model?.provider && error)
  const model = picked.model && !isGone ? picked.model : defaultModel
  const efforts = find(model)?.efforts ?? []
  // Kept when a model doesn't have it, for the next one that does
  const effort = efforts.find(value => value === picked.effort)

  function pick(value: Picked) {
    const next = { ...picked, ...value }
    if (isSame(next.model, defaultModel)) next.model = undefined
    setPicked(next)
    localStorage.setItem(key, JSON.stringify(next))
  }

  return {
    model,
    efforts,
    effort,
    pick,
    // What goes along with a message
    body: {
      model: isSame(model, defaultModel)
        ? undefined
        : { provider: model!.provider, modelId: model!.modelId },
      effort
    }
  }
}

export type AgentModel = ReturnType<typeof useAgentModel>
