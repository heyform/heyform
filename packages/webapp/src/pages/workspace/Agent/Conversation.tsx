import { useChat } from '@ai-sdk/react'
import { useUpdateEffect } from 'ahooks'
import { getToolName, isToolUIPart } from 'ai'
import { ComponentProps, FC, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useAgentModel } from './models'
import { useParam } from '@/utils'
import { translateAIError } from '@/utils/ai-errors'

import { Button, useToast } from '@/components'

import { Composer } from './Composer'
import { Approval, Message } from './Message'
import {
  type AgentChat,
  type AgentMessage,
  type AgentToolPart,
  canRetry,
  getErrorMessage,
  isBusy,
  isClosed,
  retry,
  stopChat
} from './chat'
import { uploadFiles } from './files'

// Finds the last known snapshot of this form's questions in the chat so approval cards only show changes.
function findPreviousDrafts(messages: AgentMessage[], target: AgentToolPart): AnyMap[] | undefined {
  const toolName = getToolName(target)
  if (toolName !== 'update_form_drafts' && toolName !== 'publish_form') return undefined
  const formId = (target.input as AnyMap | undefined)?.formId
  if (typeof formId !== 'string') return undefined

  let seenTarget = false
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i].parts
    for (let j = parts.length - 1; j >= 0; j--) {
      const part = parts[j]
      if (!isToolUIPart(part)) continue
      if (part.toolCallId === target.toolCallId) {
        seenTarget = true
        continue
      }
      if (!seenTarget || part.state !== 'output-available') continue

      const name = getToolName(part)
      const output = part.output as AnyMap | undefined
      const input = part.input as AnyMap | undefined

      if (toolName === 'update_form_drafts') {
        if (
          (name === 'update_form_drafts' || name === 'get_form') &&
          output?.id === formId &&
          Array.isArray(output?.drafts)
        ) {
          return output.drafts
        }
      } else {
        if (name === 'publish_form' && input?.formId === formId && Array.isArray(input?.drafts)) {
          return input.drafts
        }
        if (name === 'get_form' && output?.id === formId && Array.isArray(output?.fields)) {
          return output.fields
        }
      }
    }
  }
  return undefined
}

interface ConversationProps {
  chat: AgentChat
  onReplied: () => void
  // Only for chats in the builder
  ChangeActions?: ComponentProps<typeof Message>['ChangeActions']
}

export const Conversation: FC<ConversationProps> = ({ chat, onReplied, ChangeActions }) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()
  const toast = useToast()
  const { messages, status, error, sendMessage, regenerate, addToolApprovalResponse } = useChat({
    chat,
    throttle: 50
  })

  const model = useAgentModel(messages)
  const busy = isBusy({ status })
  const last = messages[messages.length - 1]
  const approvals = busy
    ? []
    : (last?.parts ?? []).filter(isToolUIPart).filter(part => part.state === 'approval-requested')

  const bulkApprovals = approvals.filter(
    part => !/^(invite_members$|(?:delete|remove|trash|purge)_)/.test(getToolName(part))
  )

  const scrollRef = useRef<HTMLDivElement>(null)
  const isAtBottomRef = useRef(true)

  function handleScroll() {
    const { scrollHeight, scrollTop, clientHeight } = scrollRef.current!
    isAtBottomRef.current = scrollHeight - scrollTop - clientHeight < 40
  }

  // Follow the reply, unless the user has scrolled up to read
  useLayoutEffect(() => {
    if (isAtBottomRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, status, error])

  // The server moves a chat to the top of the list as soon as it's used
  useUpdateEffect(() => {
    onReplied()
  }, [busy])

  async function handleSend(text: string, files: File[]) {
    const { body } = model
    if (files.length === 0) {
      isAtBottomRef.current = true
      sendMessage({ text }, { body })
      return
    }

    let parts
    try {
      parts = await uploadFiles(workspaceId, chat.id, files)
    } catch (err) {
      toast({
        title: t('components.error.title'),
        message: translateAIError((err as Error).message)
      })
      throw err
    }
    // The last reply was written again in the meantime, or a change was answered
    if (isBusy(chat)) throw new Error('Busy')
    if (isClosed(chat)) return
    isAtBottomRef.current = true
    sendMessage({ text, files: parts }, { body })
  }

  function handleRegenerate() {
    isAtBottomRef.current = true
    regenerate({ body: model.body })
  }

  function approveAll() {
    bulkApprovals.forEach(({ approval }) =>
      addToolApprovalResponse({ id: approval.id, approved: true })
    )
  }

  return (
    <>
      <div ref={scrollRef} className="scrollbar min-h-0 flex-1" onScroll={handleScroll}>
        <div
          className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 lg:px-6"
          role="log"
          aria-busy={busy}
        >
          {messages.map((message, index) => (
            <Message
              key={message.id}
              message={message}
              isLast={index === messages.length - 1}
              isBusy={busy}
              onRegenerate={handleRegenerate}
              ChangeActions={ChangeActions}
            />
          ))}

          {status === 'submitted' && last?.role === 'user' && (
            <Message
              message={{ id: 'pending', role: 'assistant', parts: [] }}
              isLast={true}
              isBusy={true}
            />
          )}

          {approvals.length > 0 && (
            <div className="hf-card" role="group" aria-label={t('agent.approval')}>
              <ul className="divide-accent-light divide-y">
                {approvals.map(part => (
                  <Approval
                    key={part.toolCallId}
                    part={part}
                    previousDrafts={findPreviousDrafts(messages, part)}
                    onAnswer={approved =>
                      addToolApprovalResponse({ id: part.approval.id, approved })
                    }
                  />
                ))}
              </ul>
              {approvals.length > 1 && bulkApprovals.length > 0 && (
                <div className="border-accent-light border-t p-4">
                  <Button.Ghost size="sm" onClick={approveAll}>
                    {t('agent.approveAll')}
                  </Button.Ghost>
                </div>
              )}
            </div>
          )}

          {error && !busy && (
            <div className="text-error flex items-center gap-3 text-sm/6" role="alert">
              <span className="min-w-0 break-words">
                {translateAIError(getErrorMessage(error))}
              </span>
              {canRetry({ messages }, !!ChangeActions) && (
                <Button.Ghost size="sm" onClick={() => retry(chat, model.body)}>
                  {t('components.error.retry')}
                </Button.Ghost>
              )}
            </div>
          )}
        </div>
      </div>

      <Composer model={model} isBusy={busy} onSend={handleSend} onStop={() => stopChat(chat)} />
    </>
  )
}
