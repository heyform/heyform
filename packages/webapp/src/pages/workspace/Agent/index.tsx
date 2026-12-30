import { IconEdit, IconMessages, IconX } from '@tabler/icons-react'
import { useRequest } from 'ahooks'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useAgentModels } from './models'
import { AgentService } from '@/services'
import { cn, useParam, useRouter } from '@/utils'
import { translateAIError } from '@/utils/ai-errors'

import { Button, EmptyState, Loader, Tooltip } from '@/components'
import { AgentChatSummaryType } from '@/types'

import { ChatList, ChatMenu } from './ChatList'
import { Conversation } from './Conversation'
import { AgentModelsProvider, NewChat } from './NewChat'
import { type AgentMessage, getRunningChat, openChat } from './chat'

const SUGGESTIONS = [
  'agent.suggestions.submissions',
  'agent.suggestions.feedback',
  'agent.suggestions.completion'
]

interface SavedChatProps {
  onReplied: () => void
}

const SavedChat: FC<SavedChatProps> = ({ onReplied }) => {
  const { t } = useTranslation()

  const router = useRouter()
  const { workspaceId, chatId } = useParam()

  const { data: chat, error } = useRequest(async () => {
    const running = getRunningChat(workspaceId, chatId)

    if (running) {
      return running
    }

    const { messages } = await AgentService.chat(workspaceId, chatId)
    return openChat(workspaceId, chatId, messages as AgentMessage[])
  })

  if (error) {
    return (
      <EmptyState
        className="m-auto border-none bg-transparent"
        headline={translateAIError(error.message)}
        buttonTitle={t('agent.newChat')}
        onClick={() => router.replace(`/workspace/${workspaceId}/agent`)}
      />
    )
  }

  if (!chat) {
    return <Loader className="m-auto h-6 w-6" />
  }

  return <Conversation chat={chat} onReplied={onReplied} />
}

const AgentPage: FC = () => {
  const { t } = useTranslation()

  const { workspaceId, chatId } = useParam()
  const router = useRouter()
  const [isListOpen, setListOpen] = useState(false)

  const { data: chats, refresh } = useRequest(() => AgentService.chats(workspaceId))
  const models = useAgentModels()
  const { hasProvider } = models
  const chat: AgentChatSummaryType | undefined = chats?.find(({ id }) => id === chatId)
  const pathOf = (id: string) => `/workspace/${workspaceId}/agent/${id}`

  async function handleSend(text: string, body: object) {
    const id = await AgentService.create(workspaceId, text)
    openChat(workspaceId, id).sendMessage({ text }, { body })
    router.push(pathOf(id))
    refresh()
  }

  function handleDeleted(id: string) {
    if (id === chatId) {
      router.replace(`/workspace/${workspaceId}/agent`)
    }
  }

  return (
    <div className="relative flex min-h-0 flex-1">
      <aside
        className={cn(
          'border-accent-light bg-foreground flex w-full flex-col lg:w-72 lg:shrink-0',
          hasProvider ? 'lg:border-e' : 'lg:absolute lg:start-0 lg:top-0',
          isListOpen ? 'max-lg:absolute max-lg:inset-0 max-lg:z-[1]' : 'max-lg:hidden'
        )}
      >
        <ChatList
          chats={chats}
          chatId={chatId}
          hasProvider={hasProvider}
          pathOf={pathOf}
          onSelect={() => setListOpen(false)}
          onChanged={refresh}
          onDeleted={handleDeleted}
        >
          <div className="flex items-center justify-between gap-1">
            <h1 className="me-auto text-base/6 font-semibold">{t('agent.title')}</h1>
            {hasProvider && (
              <Tooltip label={t('agent.newChat')}>
                <Link
                  className="text-primary hover:bg-accent-light flex h-8 w-8 items-center justify-center rounded-md transition-colors lg:-me-1.5"
                  to={`/workspace/${workspaceId}/agent`}
                  aria-label={t('agent.newChat')}
                  onClick={() => setListOpen(false)}
                >
                  <IconEdit className="h-5 w-5" />
                </Link>
              </Tooltip>
            )}
            <Button.Link
              className="-me-2 lg:hidden"
              size="sm"
              iconOnly
              aria-label={t('components.close')}
              onClick={() => setListOpen(false)}
            >
              <IconX className="h-5 w-5" />
            </Button.Link>
          </div>
        </ChatList>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <header
          className={cn('border-accent-light flex h-12 shrink-0 items-center gap-2 border-b px-4', {
            'lg:hidden': !chat,
            hidden: !hasProvider
          })}
        >
          <Button.Link
            className="-ms-2 lg:hidden"
            size="sm"
            iconOnly
            aria-label={t('agent.chats')}
            onClick={() => setListOpen(true)}
          >
            <IconMessages className="h-5 w-5" />
          </Button.Link>
          <h2 className="truncate text-sm/6 font-medium">
            <bdi>{chat?.title ?? t(chatId ? 'agent.title' : 'agent.newChat')}</bdi>
          </h2>
          {chat && <ChatMenu chat={chat} onChanged={refresh} onDeleted={handleDeleted} />}
        </header>

        <AgentModelsProvider models={models}>
          {chatId ? (
            <SavedChat key={chatId} onReplied={refresh} />
          ) : (
            <NewChat
              headline={t('agent.headline')}
              suggestions={SUGGESTIONS.map(suggestion => t(suggestion))}
              onSend={handleSend}
            />
          )}
        </AgentModelsProvider>
      </section>
    </div>
  )
}

export default function WorkspaceAgent() {
  const { workspaceId } = useParam()

  return <AgentPage key={workspaceId} />
}
