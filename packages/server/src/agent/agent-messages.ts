import { BadRequestException, ConflictException } from '@nestjs/common'
import { type UIMessage, generateId, isToolUIPart } from 'ai'
import { isDeepStrictEqual } from 'util'

const MAX_TEXT_LENGTH = 10_000

// Tool results live in the history, so a chat can grow large. The model only sees recent ones.
const MAX_HISTORY_LENGTH = 4_000_000

type Part = UIMessage['parts'][number]

// Settles every change that waits for an answer. Anything not approved by ID is declined.
function answerApprovals(message: UIMessage, approved: Set<string>, isAnswer: boolean): UIMessage {
  return {
    ...message,
    parts: message.parts.map(part => {
      if (!isToolUIPart(part) || part.state !== 'approval-requested') return part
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

// Adds what the browser sent to the stored history. The browser only sends new text or its
// answers to pending changes, never history, so it can't invent tool results or approvals.
export function nextMessages(history: UIMessage[], input: unknown): UIMessage[] {
  const { text, approvals } = (input ?? {}) as { text?: unknown; approvals?: unknown }
  const last = history[history.length - 1]
  const earlier = history.slice(0, -1)

  if (approvals !== undefined) {
    if (
      !Array.isArray(approvals) ||
      !approvals.every(a => typeof a?.id === 'string' && typeof a?.approved === 'boolean')
    )
      throw new BadRequestException('Invalid approvals')
    const has = (state: string) =>
      last?.parts.some(part => isToolUIPart(part) && part.state === state)
    // The reply stopped after the answer was saved, but before the change ran. Carry on with the
    // saved answer.
    if (!has('approval-requested') && has('approval-responded')) return history
    if (!has('approval-requested'))
      throw new ConflictException('There is no change waiting for approval')
    const approved = new Set<string>(approvals.filter(a => a.approved).map(a => a.id))
    return [...earlier, answerApprovals(last, approved, true)]
  }

  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT_LENGTH)
    throw new BadRequestException(`Messages must be 1-${MAX_TEXT_LENGTH} characters`)
  if (JSON.stringify(history).length > MAX_HISTORY_LENGTH)
    throw new BadRequestException('This chat is full. Please start a new one.')

  const message: UIMessage = {
    id: generateId(),
    role: 'user',
    parts: [{ type: 'text', text: text.trim() }]
  }
  // Trying again after the provider failed sends the unanswered message once more.
  if (last?.role === 'user' && isDeepStrictEqual(last.parts, message.parts)) return history

  return [...earlier, ...(last ? [answerApprovals(last, new Set(), false)] : []), message]
}

// A reply that failed before the model said or did anything has no content.
export function hasContent({ parts }: UIMessage): boolean {
  return parts.some(part => part.type !== 'step-start')
}
