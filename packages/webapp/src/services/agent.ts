import type { FileUIPart, UIMessage } from 'ai'

import { apollo, getDeviceId } from '@/utils'

import {
  AGENT_CHATS_GQL,
  AGENT_CHAT_GQL,
  AGENT_MODELS_GQL,
  AGENT_MODEL_GQL,
  CREATE_AGENT_CHAT_GQL,
  DELETE_AGENT_CHAT_GQL,
  RENAME_AGENT_CHAT_GQL
} from '@/consts'
import { AgentChatSummaryType, AgentChatType, AgentModelType, AgentModelsType } from '@/types'

export class AgentService {
  static model(teamId: string) {
    return apollo.query<AgentModelType | null>({
      query: AGENT_MODEL_GQL,
      variables: { input: { teamId } },
      fetchPolicy: 'no-cache'
    })
  }

  // What people can pick for a chat
  static models(teamId: string) {
    return apollo.query<AgentModelsType[]>({
      query: AGENT_MODELS_GQL,
      variables: { input: { teamId } },
      fetchPolicy: 'no-cache'
    })
  }

  // Those about one form, which are in its builder, or those of the Agent page
  static chats(teamId: string, formId?: string) {
    return apollo.query<AgentChatSummaryType[]>({
      query: AGENT_CHATS_GQL,
      variables: { input: { teamId, formId } },
      fetchPolicy: 'no-cache'
    })
  }

  static chat(teamId: string, chatId: string) {
    return apollo.query<AgentChatType<UIMessage>>({
      query: AGENT_CHAT_GQL,
      variables: { input: { teamId, chatId } },
      fetchPolicy: 'no-cache'
    })
  }

  static create(teamId: string, title: string, formId?: string) {
    return apollo.mutate<string>({
      mutation: CREATE_AGENT_CHAT_GQL,
      variables: { input: { teamId, title, formId } }
    })
  }

  // Gives the file as it is in a message
  static async attach(teamId: string, chatId: string, file: File): Promise<FileUIPart> {
    const body = new FormData()
    body.append('file', file)
    const response = await fetch(`/api/workspaces/${teamId}/agent/chats/${chatId}/files`, {
      method: 'POST',
      headers: { 'X-Device-Id': getDeviceId() || '' },
      body
    })
    const result = await response.json().catch(() => null)
    if (response.ok && result) return result
    // A proxy in front of the server can refuse it too, with a page instead of a message
    throw new Error(
      response.status === 413
        ? 'File too large'
        : [result?.message ?? response.statusText].flat().join('. ')
    )
  }

  static rename(teamId: string, chatId: string, title: string) {
    return apollo.mutate<boolean>({
      mutation: RENAME_AGENT_CHAT_GQL,
      variables: { input: { teamId, chatId, title } }
    })
  }

  static delete(teamId: string, chatId: string) {
    return apollo.mutate<boolean>({
      mutation: DELETE_AGENT_CHAT_GQL,
      variables: { input: { teamId, chatId } }
    })
  }
}
