import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconChevronLeft,
  IconHistory,
  IconPlus
} from '@tabler/icons-react'
import { useDebounceFn, useRequest } from 'ahooks'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useAgentModels } from '@/pages/workspace/Agent/models'
import { AgentService } from '@/services'
import { cn, useParam } from '@/utils'
import { translateAIError } from '@/utils/ai-errors'

import { Button, Loader, Tooltip, useToast } from '@/components'
import { ChatList } from '@/pages/workspace/Agent/ChatList'
import { Conversation } from '@/pages/workspace/Agent/Conversation'
import { AgentModelsProvider, NewChat } from '@/pages/workspace/Agent/NewChat'
import { type AgentMessage, getRunningChat } from '@/pages/workspace/Agent/chat'

import { useStoreContext } from '../store'
import { useBuilderAgent } from './AgentProvider'

const SUGGESTIONS = [
  'agent.builder.suggestions.questions',
  'agent.builder.suggestions.logic',
  'agent.builder.suggestions.theme'
]

const ChangeActions: FC<{ messageId: string }> = ({ messageId }) => {
  const { t } = useTranslation()
  const { changes, toggleChanges } = useBuilderAgent()
  const change = changes[messageId]

  if (!change) return null

  const Icon = change.isUndone ? IconArrowForwardUp : IconArrowBackUp
  return (
    <div className="hf-card-muted text-secondary flex items-center justify-between gap-2 py-1 pe-1 ps-3 text-sm/6">
      <span role="status">
        {t(change.isUndone ? 'agent.builder.undone' : 'agent.builder.changed')}
      </span>
      <Button.Link size="sm" onClick={() => toggleChanges(messageId)}>
        <Icon className="h-4 w-4 rtl:-scale-x-100" />
        {t(change.isUndone ? 'agent.builder.redo' : 'agent.builder.undo')}
      </Button.Link>
    </div>
  )
}

export default function BuilderAgent() {
  const { t } = useTranslation()

  const { workspaceId, formId } = useParam()
  const { dispatch } = useStoreContext()
  const toast = useToast()
  const { chat, showChat, openFormChat } = useBuilderAgent()
  const models = useAgentModels()
  const [isListOpen, setListOpen] = useState(false)

  async function load(chatId: string) {
    if (chatId === chat?.id) return chat
    const running = getRunningChat(workspaceId, chatId)
    if (running) return running
    const { messages } = await AgentService.chat(workspaceId, chatId)
    return openFormChat(chatId, messages as AgentMessage[])
  }

  // Goes on with the latest chat about this form
  const { loading: isOpening, cancel: cancelOpening } = useRequest(
    async () => {
      const [latest] = await AgentService.chats(workspaceId, formId)
      return latest ? load(latest.id) : null
    },
    {
      ready: chat === undefined,
      onSuccess: showChat,
      onError: () => showChat(null)
    }
  )

  const { data: chats, refresh } = useRequest(() => AgentService.chats(workspaceId, formId), {
    ready: isListOpen,
    refreshDeps: [isListOpen]
  })
  const { run: handleReplied } = useDebounceFn(refresh, { wait: 500 })

  const {
    loading: isLoading,
    run: select,
    cancel: cancelSelect
  } = useRequest(load, {
    manual: true,
    onSuccess: showChat,
    onError: err => {
      toast({
        title: t('components.error.title'),
        message: translateAIError(err.message)
      })
    }
  })

  function handleSelect(chatId: string) {
    setListOpen(false)
    cancelOpening()
    select(chatId)
  }

  function handleNew() {
    setListOpen(false)
    // Or the chat that was still loading would replace the new one
    cancelOpening()
    cancelSelect()
    showChat(null)
  }

  async function handleSend(text: string, body: object) {
    const next = openFormChat(await AgentService.create(workspaceId, text, formId))
    next.sendMessage({ text }, { body })
    showChat(next)
  }

  return (
    <aside
      aria-labelledby="builder-agent-title"
      className="bg-foreground border-accent-light flex h-full w-full shrink-0 flex-col border-e md:w-80 xl:w-96"
      onKeyDown={event => event.stopPropagation()}
    >
      <header className="border-accent-light flex h-12 shrink-0 items-center gap-1 border-b px-4">
        <Button.Link
          className="-ms-2 lg:hidden"
          iconOnly
          size="sm"
          aria-label={t('form.builder.views.questions')}
          onClick={() =>
            dispatch({ type: 'setActiveTabName', payload: { activeTabName: 'question' } })
          }
        >
          <IconChevronLeft className="size-5 rtl:rotate-180" />
        </Button.Link>
        <h2 id="builder-agent-title" className="grow text-sm font-medium">
          {t('agent.title')}
        </h2>
        <Tooltip label={t('agent.chats')}>
          <Button.Link
            className={cn(isListOpen && 'bg-accent-light')}
            iconOnly
            size="sm"
            aria-label={t('agent.chats')}
            aria-expanded={isListOpen}
            onClick={() => setListOpen(!isListOpen)}
          >
            <IconHistory className="size-5" />
          </Button.Link>
        </Tooltip>
        <Tooltip label={t('agent.newChat')}>
          <Button.Link
            className="-me-2"
            iconOnly
            size="sm"
            aria-label={t('agent.newChat')}
            onClick={handleNew}
          >
            <IconPlus className="size-5" />
          </Button.Link>
        </Tooltip>
      </header>

      {isListOpen && (
        <div className="flex min-h-0 flex-1 flex-col pt-4">
          <ChatList
            chats={chats}
            chatId={chat?.id}
            onSelect={handleSelect}
            onChanged={refresh}
            onDeleted={id => id === chat?.id && showChat(null)}
          />
        </div>
      )}

      {/* Kept while the list is open, with what was typed */}
      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col lg:[&_[role=log]]:px-4 lg:[&_form]:px-4',
          isListOpen && 'hidden'
        )}
      >
        <AgentModelsProvider models={models}>
          {isLoading || isOpening ? (
            <Loader className="m-auto h-6 w-6" />
          ) : chat ? (
            <Conversation
              key={chat.id}
              chat={chat}
              onReplied={() => isListOpen && handleReplied()}
              ChangeActions={ChangeActions}
            />
          ) : (
            <NewChat
              headline={t('agent.builder.headline')}
              suggestions={SUGGESTIONS.map(suggestion => t(suggestion))}
              onSend={handleSend}
            />
          )}
        </AgentModelsProvider>
      </div>
    </aside>
  )
}
