import { IconMessages, IconSparkles } from '@tabler/icons-react'
import { useRequest } from 'ahooks'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { AgentModelsContext, useAgentModel } from './models'
import { AgentService } from '@/services'
import { cn, useParam, useRouter } from '@/utils'
import { translateAIError } from '@/utils/ai-errors'

import { Button, EmptyState, Loader, useToast } from '@/components'
import { useCachedAIModels, useWorkspaceStore } from '@/store'
import { AgentChatSummaryType } from '@/types'

import { ChatList, ChatMenu } from './ChatList'
import { Composer } from './Composer'
import { Conversation } from './Conversation'
import { type AgentMessage, getRunningChat, openChat } from './chat'

const SUGGESTIONS = [
  'agent.suggestions.submissions',
  'agent.suggestions.feedback',
  'agent.suggestions.completion'
]

const NoModel: FC<{ hasProvider: boolean }> = ({ hasProvider }) => {
  const { t } = useTranslation()

  const navigate = useNavigate()
  const { workspaceId } = useParam()
  const { workspace } = useWorkspaceStore()

  return (
    <EmptyState
      className="m-auto border-none bg-transparent"
      icon={<IconSparkles className="h-8 w-8" />}
      headline={t('agent.noModel.headline')}
      subHeadline={t(workspace?.isOwner ? 'agent.noModel.owner' : 'agent.noModel.member')}
      buttonTitle={
        workspace?.isOwner
          ? t(hasProvider ? 'settings.aiModels.choose' : 'settings.aiModels.addProvider')
          : undefined
      }
      onClick={() =>
        hasProvider
          ? navigate(`/workspace/${workspaceId}/settings/ai-agent`)
          : navigate(`/workspace/${workspaceId}/settings/ai-agent/providers`, {
              state: { addProvider: true }
            })
      }
    />
  )
}

interface NewChatProps {
  onCreated: () => void
}

const NewChat: FC<NewChatProps> = ({ onCreated }) => {
  const { t } = useTranslation()

  const model = useAgentModel()
  const router = useRouter()
  const toast = useToast()
  const { workspaceId } = useParam()

  const { loading, run, runAsync } = useRequest(
    async (text: string) => {
      const chatId = await AgentService.create(workspaceId, text)
      openChat(workspaceId, chatId).sendMessage({ text }, { body: model.body })
      router.push(`/workspace/${workspaceId}/agent/${chatId}`)
      onCreated()
    },
    {
      manual: true,
      onError: err => {
        toast({
          title: t('components.error.title'),
          message: translateAIError(err.message)
        })
      }
    }
  )

  return (
    <>
      <div className="scrollbar flex min-h-0 flex-1 flex-col items-center px-4">
        <div className="my-auto w-full max-w-md py-6 text-center">
          <h2 className="text-xl font-semibold" data-slot="headline">
            {t('agent.headline')}
          </h2>
          <div className="mt-6 flex flex-col gap-2">
            {SUGGESTIONS.map(suggestion => (
              <button
                key={suggestion}
                type="button"
                className="hf-card hover:bg-accent-light px-4 py-2.5 text-start text-sm/6 disabled:opacity-50"
                disabled={loading}
                onClick={() => run(t(suggestion))}
              >
                {t(suggestion)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <Composer model={model} isBusy={loading} onSend={runAsync} />
    </>
  )
}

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
  const [isListOpen, setListOpen] = useState(false)

  const { data: chats, refresh } = useRequest(() => AgentService.chats(workspaceId))
  const {
    data: model,
    loading: isModelLoading,
    error: modelError,
    refresh: refreshModel
  } = useRequest(() => AgentService.model(workspaceId))
  const {
    data: groups = [],
    loading: isListLoading,
    error: listError,
    refresh: refreshList
  } = useCachedAIModels(workspaceId, 'agent', () => AgentService.models(workspaceId))
  const error = modelError ?? listError
  // Until the list has loaded, it's taken that there is one
  const hasProvider = isListLoading || groups.length > 0
  const chat: AgentChatSummaryType | undefined = chats?.find(({ id }) => id === chatId)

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
          hasProvider={hasProvider}
          onChanged={refresh}
          onSelect={() => setListOpen(false)}
        />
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
          {chat && <ChatMenu chat={chat} onChanged={refresh} />}
        </header>

        <AgentModelsContext.Provider
          value={{ defaultModel: model, groups, loading: isListLoading }}
        >
          {error ? (
            <EmptyState
              className="m-auto break-words border-none bg-transparent"
              headline={t('components.error.title')}
              subHeadline={translateAIError(error.message)}
              buttonTitle={t('components.error.retry')}
              onClick={() => {
                if (modelError) refreshModel()
                if (listError) refreshList()
              }}
            />
          ) : chatId ? (
            <SavedChat key={chatId} onReplied={refresh} />
          ) : isModelLoading || isListLoading ? (
            <Loader className="m-auto h-6 w-6" />
          ) : model === null ? (
            <NoModel hasProvider={hasProvider} />
          ) : (
            <NewChat onCreated={refresh} />
          )}
        </AgentModelsContext.Provider>
      </section>
    </div>
  )
}

export default function WorkspaceAgent() {
  const { workspaceId } = useParam()

  return <AgentPage key={workspaceId} />
}
