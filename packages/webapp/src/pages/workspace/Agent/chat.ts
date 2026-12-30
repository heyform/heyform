import { Chat } from '@ai-sdk/react'
import {
  DefaultChatTransport,
  type DynamicToolUIPart,
  type ToolUIPart,
  type UIMessage,
  getToolName,
  isFileUIPart,
  isToolUIPart
} from 'ai'

import { AgentService } from '@/services'
import { getDeviceId } from '@/utils'

import { uploadFiles } from './files'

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

// A message that failed may not be on the server, so that chat is kept as well
export function getRunningChat(workspaceId: string, chatId: string) {
  const chat = chats.get(`${workspaceId}:${chatId}`)
  return chat && (isBusy(chat) || chat.status === 'error') ? chat : undefined
}

// Tools that run here instead of on the server, on the form that is open in the builder
export interface BrowserTools {
  has: (name: string) => boolean
  // Throws an error for the model
  run: (name: string, input: unknown, messageId: string) => unknown
  onFinish: (message: AgentMessage) => void
  // Resolves when every edit is saved, and throws when that failed
  whenSaved: () => Promise<void>
}

// The tools of the last step, which are the only ones that can still wait for something
function lastTools({ parts }: AgentMessage): AgentToolPart[] {
  const step = parts.map(({ type }) => type).lastIndexOf('step-start')
  return parts.slice(step + 1).filter(isToolUIPart)
}

const isSettled = ({ state }: AgentToolPart) =>
  ['output-available', 'output-error', 'output-denied', 'approval-responded'].includes(state)

// What the tools in the browser returned in the last reply. The server skips what it already has.
function newResults(messages: AgentMessage[], tools?: BrowserTools) {
  const reply = [...messages].reverse().find(({ role }) => role === 'assistant')
  const parts = reply ? lastTools(reply).filter(part => tools?.has(getToolName(part))) : []

  return parts.filter(isSettled).map(part => ({
    id: part.toolCallId,
    ...(part.state === 'output-error' ? { error: part.errorText } : { output: part.output })
  }))
}

// The server has the history, so it only needs what's new: a message, the answers to the changes
// it asked about, or results of the tools that ran here.
function newInput(messages: AgentMessage[], tools?: BrowserTools) {
  const { role, parts } = messages[messages.length - 1]
  const results = newResults(messages, tools)
  const done = results.length > 0 ? { results } : {}

  if (role === 'user') {
    const text = parts.map(part => (part.type === 'text' ? part.text : '')).join('')
    // The server has them already
    const files = parts.filter(isFileUIPart).map(({ url }) => url.slice(url.lastIndexOf('/') + 1))
    return { ...done, text, ...(files.length > 0 && { files }) }
  }

  const approvals = parts
    .filter(isToolUIPart)
    .filter(part => part.state === 'approval-responded')
    .map(({ approval }) => ({ id: approval.id, approved: approval.approved }))
  return approvals.length > 0 ? { ...done, approvals } : { results }
}

// What a chat does other than waiting for a new message or carrying on by itself
type Phase = 'retrying' | 'stopped'

const phases = new WeakMap<AgentChat, Phase>()

export function openChat(
  workspaceId: string,
  chatId: string,
  messages: AgentMessage[] = [],
  tools?: BrowserTools
) {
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
      prepareSendMessagesRequest: async ({ messages, trigger, body }) => {
        const isRetry = phases.get(chat) === 'retrying'
        phases.delete(chat)
        // The server may or may not have saved a message that failed. It can tell from the same one.
        if (!isRetry || messages[messages.length - 1].role === 'assistant') {
          input =
            trigger === 'regenerate-message' ? { regenerate: true } : newInput(messages, tools)
        }
        // An approved change starts from what is saved, such as the draft that is published
        if ('approvals' in input) await tools?.whenSaved()

        return {
          headers: { 'X-Device-Id': getDeviceId() || '' },
          body: { ...input, ...body }
        }
      }
    }),
    // Carries on once every change is answered and every tool that runs here is done
    sendAutomaticallyWhen: ({ messages }) => {
      const last = messages[messages.length - 1]
      const parts = last?.role === 'assistant' ? lastTools(last) : []
      const isAnswered = parts.some(({ state }) => state === 'approval-responded')
      const hasResults = parts.some(part => tools?.has(getToolName(part)))
      return (
        parts.every(isSettled) && (isAnswered || (hasResults && phases.get(chat) !== 'stopped'))
      )
    },
    onToolCall: ({ toolCall: { toolName, toolCallId, input } }) => {
      if (!tools?.has(toolName) || phases.get(chat) === 'stopped') return
      const tool = toolName as never
      const messageId = chat.lastMessage!.id

      // Not awaited: the chat adds a result when it has dealt with this call
      try {
        const output = tools.run(toolName, input, messageId) as never
        chat.addToolOutput({ tool, toolCallId, output })
      } catch (error) {
        const errorText = error instanceof Error ? error.message : String(error)
        chat.addToolOutput({ state: 'output-error', tool, toolCallId, errorText })
      }
    },
    onFinish: ({ message }) => tools?.onFinish(message)
  })

  chats.set(`${workspaceId}:${chatId}`, chat)
  return chat
}

// A tool that is just done would otherwise make the chat carry on
export function stopChat(chat: AgentChat) {
  phases.set(chat, 'stopped')
  return chat.stop()
}

const closed = new WeakSet<AgentChat>()

export const isClosed = (chat: AgentChat) => closed.has(chat)

// Stops a chat whose tools can't run anymore
export function closeChat(chat: AgentChat) {
  closed.add(chat)
  for (const [key, value] of chats) if (value === chat) chats.delete(key)
  return stopChat(chat)
}

interface FirstMessage {
  text: string
  files: File[]
  body: object
  // Only for a chat in the builder
  formId?: string
}

// Creates a chat and sends the first message
export async function startChat(
  workspaceId: string,
  { text, files, body, formId }: FirstMessage,
  open: (chatId: string) => AgentChat = chatId => openChat(workspaceId, chatId)
) {
  const chatId = await AgentService.create(workspaceId, text || files[0].name, formId)

  if (files.length === 0) {
    const chat = open(chatId)
    chat.sendMessage({ text }, { body })
    return chat
  }

  try {
    const parts = await uploadFiles(workspaceId, chatId, files)
    const chat = open(chatId)
    if (isClosed(chat)) throw new Error('Closed while uploading')
    chat.sendMessage({ text, files: parts }, { body })
    return chat
  } catch (error) {
    // An empty chat would stay in the list
    AgentService.delete(workspaceId, chatId).catch(() => {})
    throw error
  }
}

function hasContent({ parts }: AgentMessage) {
  return parts.some(part => part.type !== 'step-start')
}

// Where the part of a reply starts that comes after its last tool
const afterTools = ({ parts }: AgentMessage) => parts.map(isToolUIPart).lastIndexOf(true) + 1

// Every tool is done, but the model never got to say or do anything with the results. An approved
// change without a result is different: it may have taken effect.
function isWaitingForModel(message: AgentMessage) {
  const rest = message.parts.slice(afterTools(message))
  return (
    rest.length < message.parts.length &&
    message.parts.filter(isToolUIPart).every(({ state }) => state.startsWith('output-')) &&
    !rest.some(part => part.type === 'text' && part.text.trim())
  )
}

// Sends the last message or results again, without what a failure can leave behind
export function retry(chat: AgentChat, body: object) {
  chat.messages = chat.messages
    .filter(hasContent)
    .map((message, index, { length }) =>
      message.role === 'assistant' && index === length - 1
        ? { ...message, parts: message.parts.slice(0, afterTools(message)) }
        : message
    )
  phases.set(chat, 'retrying')
  return chat.sendMessage(undefined, { body })
}

export function canRetry({ messages }: Pick<AgentChat, 'messages'>, isBuilder = false) {
  const last = messages.filter(hasContent).pop()

  return (
    last?.role === 'user' || (isBuilder && last?.role === 'assistant' && isWaitingForModel(last))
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
