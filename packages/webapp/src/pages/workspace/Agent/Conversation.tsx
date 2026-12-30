import { useChat } from '@ai-sdk/react'
import { useUpdateEffect } from 'ahooks'
import { getToolName, isToolUIPart } from 'ai'
import { FC, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useAgentModel } from './models'
import { translateAIError } from '@/utils/ai-errors'

import { Button } from '@/components'

import { Composer } from './Composer'
import { Approval, Message } from './Message'
import { type AgentChat, canRetry, getErrorMessage, isBusy, retry } from './chat'

interface ConversationProps {
  chat: AgentChat
  onReplied: () => void
}

export const Conversation: FC<ConversationProps> = ({ chat, onReplied }) => {
  const { t } = useTranslation()
  const { messages, status, error, sendMessage, regenerate, stop, addToolApprovalResponse } =
    useChat({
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
  useUpdateEffect(() => onReplied(), [busy])

  function handleSend(text: string) {
    isAtBottomRef.current = true
    sendMessage({ text }, { body: model.body })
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
              {canRetry({ messages }) && (
                <Button.Ghost size="sm" onClick={() => retry(chat, model.body)}>
                  {t('components.error.retry')}
                </Button.Ghost>
              )}
            </div>
          )}
        </div>
      </div>

      <Composer model={model} isBusy={busy} onSend={handleSend} onStop={stop} />
    </>
  )
}
