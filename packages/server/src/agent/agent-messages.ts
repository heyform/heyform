import { BadRequestException, ConflictException } from '@nestjs/common'
import { type FileUIPart, type UIMessage, generateId, getToolName, isToolUIPart } from 'ai'
import { isDeepStrictEqual } from 'util'

import { limited } from './agent-tools'
import { BROWSER_TOOLS } from './builder-tools'

const MAX_TEXT_LENGTH = 10_000
const MAX_ERROR_LENGTH = 2_000

// Tool results live in the history, so a chat can grow large. The model only sees recent ones.
const MAX_HISTORY_LENGTH = 4_000_000

// Kept with each reply
export interface AgentReplyMetadata {
  duration?: number
  imageAttempts?: number
  // What wrote it
  provider: string
  modelId: string
  modelName: string
  effort?: string
  // It created or changed something, so writing it again could do that twice
  changed?: boolean
}

// What the browser sends: a new message, answers to pending changes, or a request to write the
// last reply again. Results of the tools that ran in the builder can come with any of them, or
// on their own to carry on with the reply.
interface AgentInput {
  text?: unknown
  // IDs of what was attached. AgentService looks them up.
  files?: unknown
  approvals?: unknown
  regenerate?: unknown
  results?: unknown
}

type Part = UIMessage['parts'][number]

// Settles every change that waits for an answer. Anything not approved by ID is declined.
function answerApprovals(message: UIMessage, approved: Set<string>, isAnswer: boolean): UIMessage {
  return {
    ...message,
    parts: message.parts.map(part => {
      if (!isToolUIPart(part)) return part
      if (part.state === 'approval-responded' && part.approval.approved) {
        // Close interrupted calls before a new question so the model gets a matching result.
        return {
          ...part,
          state: 'output-error',
          errorText: 'Outcome unknown. Do not repeat this change.'
        } as Part
      }
      if (part.state !== 'approval-requested') return part
      const isApproved = approved.has(part.approval.id)
      return {
        ...part,
        // An answer goes to the model as a response. A pending change that was passed over for a
        // new message is closed for good.
        state: isAnswer ? 'approval-responded' : 'output-denied',
        approval: {
          ...part.approval,
          approved: isApproved,
          ...(!isApproved && { reason: 'The user declined this change.' })
        }
      } as Part
    })
  }
}

const isWaitingForBrowser = (part: Part) =>
  isToolUIPart(part) && part.state === 'input-available' && BROWSER_TOOLS.has(getToolName(part))

// Fills in what the builder's tools returned. Only calls the model really made and that still
// wait for a result can get one, so the rest of the history stays as the server wrote it.
function settleResults(message: UIMessage, input: unknown): UIMessage {
  if (!message.parts.some(isWaitingForBrowser)) return message
  const results = input ?? []
  if (
    !Array.isArray(results) ||
    !results.every(
      r => typeof r?.id === 'string' && (r.error === undefined || typeof r.error === 'string')
    )
  )
    throw new BadRequestException('Invalid results')
  const byId = new Map(results.map(result => [result.id, result]))
  return {
    ...message,
    parts: message.parts.map(part => {
      if (!isWaitingForBrowser(part) || !isToolUIPart(part)) return part
      const result = byId.get(part.toolCallId) ?? {
        error: 'Stopped before it was done. Read the form to see how it is now.'
      }
      return (
        result.error === undefined
          ? { ...part, state: 'output-available', output: limited(result.output) }
          : {
              ...part,
              state: 'output-error',
              errorText: result.error.slice(0, MAX_ERROR_LENGTH)
            }
      ) as Part
    })
  }
}

// Results that are already saved are sent again when the model failed after them. What is left of
// that attempt goes, so the reply carries on from the last tool.
function withoutFailedStep(message: UIMessage): UIMessage {
  const { parts } = message
  const lastTool = parts.map(part => isToolUIPart(part)).lastIndexOf(true)
  const failed = parts.findIndex((part, i) => i > lastTool && part.type === 'step-start')
  const attempt = failed < 0 ? [] : parts.slice(failed)
  if (lastTool < 0 || attempt.some(part => part.type === 'text' && part.text.trim()))
    throw new ConflictException('This reply is not waiting for results')
  return { ...message, parts: parts.slice(0, parts.length - attempt.length) }
}

// Adds what the browser sent to the stored history. The browser never sends history, so it can't
// invent approvals, or results of tools that ran on the server.
export function nextMessages(
  history: UIMessage[],
  input: unknown,
  files: FileUIPart[] = []
): UIMessage[] {
  const { text, approvals, regenerate, results } = (input ?? {}) as AgentInput
  const stored = history[history.length - 1]
  const last = stored && settleResults(stored, results)
  const earlier = history.slice(0, -1)
  const has = (state: string) =>
    last?.parts.some(part => isToolUIPart(part) && part.state === state)

  if (regenerate === true) {
    if (!last) throw new BadRequestException('There is no reply to write again')
    // The last attempt failed before there was a reply.
    if (last.role === 'user') return history
    const isApproved = (part: Part) =>
      isToolUIPart(part) && part.state === 'approval-responded' && part.approval.approved
    if ((last.metadata as AgentReplyMetadata)?.changed || last.parts.some(isApproved))
      throw new ConflictException("This reply changed something, so it can't be written again")
    return earlier
  }

  if (approvals !== undefined) {
    if (
      !Array.isArray(approvals) ||
      !approvals.every(a => typeof a?.id === 'string' && typeof a?.approved === 'boolean')
    )
      throw new BadRequestException('Invalid approvals')
    // A saved answer may have already taken effect, even when its result never arrived.
    if (has('approval-responded') || !has('approval-requested'))
      throw new ConflictException('There is no change waiting for approval')
    const approved = new Set<string>(approvals.filter(a => a.approved).map(a => a.id))
    return [...earlier, answerApprovals(last, approved, true)]
  }

  if (results !== undefined && text === undefined) {
    if (!last || has('approval-requested') || has('approval-responded'))
      throw new ConflictException('This reply is not waiting for results')
    return [...earlier, withoutFailedStep(last)]
  }

  if (
    typeof text !== 'string' ||
    (!text.trim() && files.length === 0) ||
    text.length > MAX_TEXT_LENGTH
  )
    throw new BadRequestException(`Messages must be 1-${MAX_TEXT_LENGTH} characters`)
  if (JSON.stringify(history).length > MAX_HISTORY_LENGTH)
    throw new BadRequestException('This chat is full. Please start a new one.')

  const message: UIMessage = {
    id: generateId(),
    role: 'user',
    parts: [...files, ...(text.trim() ? [{ type: 'text' as const, text: text.trim() }] : [])]
  }
  // Trying again after the provider failed sends the unanswered message once more.
  if (last?.role === 'user' && isDeepStrictEqual(last.parts, message.parts)) return history

  return [...earlier, ...(last ? [answerApprovals(last, new Set(), false)] : []), message]
}

// A reply that failed before the model said or did anything has no content.
export function hasContent({ parts }: UIMessage): boolean {
  return parts.some(part => part.type !== 'step-start')
}
