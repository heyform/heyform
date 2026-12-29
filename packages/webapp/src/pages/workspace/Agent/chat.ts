import { Chat } from '@ai-sdk/react'
import {
  DefaultChatTransport,
  type DynamicToolUIPart,
  type ToolUIPart,
  type UIMessage,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses
} from 'ai'

import { getDeviceId } from '@/utils'

// See AgentReplyMetadata on the server
export interface AgentMessageMetadata {
  duration?: number
  provider?: string
  modelId?: string
  modelName?: string
  effort?: string
  changed?: boolean
}

export type AgentMessage = UIMessage<AgentMessageMetadata>
export type AgentChat = Chat<AgentMessage>
export type AgentToolPart = ToolUIPart | DynamicToolUIPart

// Kept outside React, so a reply carries on while the user looks at another page
const chats = new Map<string, AgentChat>()

export function isBusy({ status }: Pick<AgentChat, 'status'>) {
  return status === 'submitted' || status === 'streaming'
}

export function getRunningChat(chatId: string) {
  const chat = chats.get(chatId)
  return chat && isBusy(chat) ? chat : undefined
}

// The server has the history, so it only needs what's new: a message, or the answers to the
// changes it asked about.
function newInput(messages: AgentMessage[]) {
  const { role, parts } = messages[messages.length - 1]

  if (role === 'user') {
    return { text: parts.map(part => (part.type === 'text' ? part.text : '')).join('') }
  }

  return {
    approvals: parts
      .filter(isToolUIPart)
      .filter(part => part.state === 'approval-responded')
      .map(({ approval }) => ({ id: approval.id, approved: approval.approved }))
  }
}

export function openChat(workspaceId: string, chatId: string, messages: AgentMessage[] = []) {
  for (const [id, chat] of chats) {
    if (!isBusy(chat)) {
      chats.delete(id)
    }
  }

  let input: object

  const chat: AgentChat = new Chat<AgentMessage>({
    id: chatId,
    messages,
    transport: new DefaultChatTransport({
      api: `/api/workspaces/${workspaceId}/agent/chats/${chatId}/messages`,
      prepareSendMessagesRequest: ({ messages, trigger, body: { isRetry, ...settings } = {} }) => {
        // The server may or may not have saved a request that failed. It can tell from the same one.
        if (!isRetry) {
          input = trigger === 'regenerate-message' ? { regenerate: true } : newInput(messages)
        }

        return {
          headers: { 'X-Device-Id': getDeviceId() || '' },
          body: { ...input, ...settings }
        }
      }
    }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses
  })

  chats.set(chatId, chat)
  return chat
}

function hasContent({ parts }: AgentMessage) {
  return parts.some(part => part.type !== 'step-start')
}

// Sends the last message or approval again, without the empty reply a failure can leave behind
export function retry(chat: AgentChat, body: object) {
  chat.messages = chat.messages.filter(hasContent)
  return chat.sendMessage(undefined, { body: { ...body, isRetry: true } })
}

export function canRetry({ messages }: Pick<AgentChat, 'messages'>) {
  const last = messages.filter(hasContent).pop()

  return (
    last?.role === 'user' ||
    !!last?.parts.some(part => isToolUIPart(part) && part.state === 'approval-responded')
  )
}

export function getErrorMessage({ message }: Error): string {
  try {
    return [JSON.parse(message).message].flat().join('. ') || message
  } catch {
    return message
  }
}

export function formatDuration(milliseconds: number, locale: string) {
  const total = Math.max(1, Math.round(milliseconds / 1000))
  const format = (value: number, unit: string) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60

  return [minutes && format(minutes, 'minute'), seconds && format(seconds, 'second')]
    .filter(Boolean)
    .join(' ')
}
